from __future__ import annotations

import hashlib
import io
import json
import sqlite3
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote

import qrcode
import qrcode.image.svg

from ..models import CreateBillRequest, CreateReturnRequest


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def current_fy(dt: datetime | None = None) -> str:
    d = dt or datetime.now(timezone.utc)
    start_year = d.year if d.month >= 4 else d.year - 1
    end_year = (start_year + 1) % 100
    return f"{start_year % 100:02d}{end_year:02d}"


def verify_pin_hash(pin: str, stored_hash: str) -> bool:
    if ":" not in stored_hash:
        return False
    salt, digest = stored_hash.split(":", 1)
    calc = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt.encode("utf-8"), 50000).hex()
    return calc == digest


def hash_pin(pin: str, salt: str = "kp-salt") -> str:
    digest = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt.encode("utf-8"), 50000).hex()
    return f"{salt}:{digest}"


def next_bill_number(conn: sqlite3.Connection, prefix: str = "KP", dt: datetime | None = None) -> tuple[int, str]:
    fy = current_fy(dt)
    row = conn.execute(
        "SELECT id, next_no FROM invoice_series WHERE fy = ? AND prefix = ?",
        (fy, prefix),
    ).fetchone()
    if row is None:
        conn.execute(
            "INSERT INTO invoice_series (fy, prefix, next_no) VALUES (?, ?, 2)",
            (fy, prefix),
        )
        series_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
        seq = 1
    else:
        series_id = row["id"]
        seq = row["next_no"]
        conn.execute("UPDATE invoice_series SET next_no = ? WHERE id = ?", (seq + 1, series_id))
    # Max 16 characters per GST invoice rule
    bill_no = f"{prefix}{fy}-{seq:05d}"[:16]
    return series_id, bill_no


def get_effective_tax_rate_bp(conn: sqlite3.Connection, hsn: str, bill_date: str) -> int:
    row = conn.execute(
        """
        SELECT rate_bp FROM tax_rates
        WHERE hsn = ?
          AND effective_from <= ?
          AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC
        LIMIT 1
        """,
        (hsn, bill_date[:10], bill_date[:10]),
    ).fetchone()
    return int(row["rate_bp"]) if row else 0


def compute_bill_document_meta(
    tax_mode: str,
    lines: list[dict[str, Any]],
    buyer_gstin: str | None = None,
) -> dict[str, str]:
    """
    Determine the statutory Indian GST bill heading:
      - Unregistered store -> RETAIL MEMO (cannot collect GST)
      - Composition store -> BILL OF SUPPLY (Rule 49 + mandatory declaration)
      - Regular store:
          * All lines 0% exempt -> BILL OF SUPPLY (Section 31(3)(c) & Rule 49)
          * Mixed 0% + taxable lines to unregistered buyer -> INVOICE-CUM-BILL OF SUPPLY (Rule 46A)
          * All taxable lines or B2B buyer with GSTIN -> TAX INVOICE (Section 31)
    """
    mode = (tax_mode or "regular").lower()
    if mode == "unregistered":
        return {
            "document_type": "retail_memo",
            "document_title": "RETAIL MEMO",
            "document_subtitle": "Unregistered shop — GST not charged",
        }
    if mode == "composition":
        return {
            "document_type": "bill_of_supply",
            "document_title": "BILL OF SUPPLY",
            "document_subtitle": "Composition taxable person, not eligible to collect tax on supplies",
        }
    has_taxable = any(int(ln.get("tax_rate_bp") or 0) > 0 for ln in lines)
    has_exempt = any(int(ln.get("tax_rate_bp") or 0) == 0 for ln in lines)
    if not has_taxable:
        return {
            "document_type": "bill_of_supply",
            "document_title": "BILL OF SUPPLY",
            "document_subtitle": "0% / exempt goods only (Sec 31(3)(c), Rule 49)",
        }
    if has_taxable and has_exempt and not (buyer_gstin or "").strip():
        return {
            "document_type": "invoice_cum_bill_of_supply",
            "document_title": "INVOICE-CUM-BILL OF SUPPLY",
            "document_subtitle": "Taxable & 0% exempt goods to unregistered buyer (Rule 46A)",
        }
    return {
        "document_type": "tax_invoice",
        "document_title": "TAX INVOICE",
        "document_subtitle": "GST Tax Invoice (Section 31)",
    }


def build_upi_uri(
    vpa: str,
    store_name: str,
    amount_paise: int,
    note: str,
    tr_ref: str = "",
    mc: str = "5411",
) -> str:
    """Build standard NPCI UPI deep-link URI with bill reference (tr), note (tn), and grocery MCC (5411)."""
    rupees = f"{amount_paise / 100:.2f}"
    ref = (tr_ref or note or "").strip()[:35]
    parts = [
        f"pa={quote(vpa)}",
        f"pn={quote(store_name)}",
        f"am={rupees}",
        "cu=INR",
        f"tn={quote(note[:50])}",
    ]
    if ref:
        parts.append(f"tr={quote(ref)}")
    if mc:
        parts.append(f"mc={quote(mc)}")
    return "upi://pay?" + "&".join(parts)


def build_upi_qr_svg(uri: str) -> str:
    factory = qrcode.image.svg.SvgPathImage
    img = qrcode.make(uri, image_factory=factory, box_size=10, border=2)
    buf = io.BytesIO()
    img.save(buf)
    return buf.getvalue().decode("utf-8")


def create_bill(
    conn: sqlite3.Connection,
    req: CreateBillRequest,
    by_user_id: int,
    created_at_override: str | None = None,
) -> dict[str, Any]:
    now = created_at_override or utc_now_iso()
    bill_date = now[:10]

    store = conn.execute("SELECT * FROM store WHERE id = 1").fetchone()
    tax_mode = store["tax_mode"]

    if req.udhaar_paise > 0 and not req.household_id:
        raise ValueError("Udhaar bills must be linked to a household (FR-PY-5).")

    household = None
    if req.household_id is not None:
        household = conn.execute("SELECT * FROM households WHERE id = ?", (req.household_id,)).fetchone()
        if not household:
            raise ValueError(f"Household {req.household_id} not found.")
        if household["status"] == "anonymized":
            raise ValueError("Cannot link a new bill to an anonymized household.")

    computed_lines: list[dict[str, Any]] = []
    subtotal_paise = 0
    total_tax_paise = 0
    sold_staple_groups: set[str] = set()

    for line_in in req.lines:
        prod = conn.execute("SELECT * FROM products WHERE id = ? AND active = 1", (line_in.product_id,)).fetchone()
        if not prod:
            raise ValueError(f"Product {line_in.product_id} not found or inactive.")

        if line_in.batch_id is not None:
            batch = conn.execute(
                "SELECT * FROM batches WHERE id = ? AND product_id = ?",
                (line_in.batch_id, prod["id"]),
            ).fetchone()
        else:
            batch = conn.execute(
                "SELECT * FROM batches WHERE product_id = ? AND active = 1 ORDER BY id ASC LIMIT 1",
                (prod["id"],),
            ).fetchone()
        if not batch:
            raise ValueError(f"No active price batch found for {prod['name']}.")

        mrp_paise = int(batch["mrp_paise"] or 0)
        unit_price_paise = line_in.unit_price_paise_override or int(batch["sell_price_paise"])
        if mrp_paise > 0 and unit_price_paise > mrp_paise:
            raise ValueError(
                f"Selling price (₹{unit_price_paise/100:.2f}) for {prod['name']} cannot exceed MRP (₹{mrp_paise/100:.2f}). "
                "All items must be sold at MRP or a discount only."
            )
        effective_mrp_paise = max(mrp_paise, unit_price_paise)
        base_qty_bu = int(prod["base_qty_bu"])

        if line_in.amount_paise is not None:
            # Amount-based loose billing: "₹50 worth of sugar" -> exact base units at current rate
            qty_bu = max(1, round((line_in.amount_paise * base_qty_bu) / unit_price_paise))
            gross_paise = line_in.amount_paise
        elif line_in.qty_bu is not None:
            qty_bu = int(line_in.qty_bu)
            gross_paise = round((qty_bu * unit_price_paise) / base_qty_bu)
        else:
            raise ValueError(f"Line for {prod['name']} must specify qty_bu or amount_paise.")

        rate_bp = get_effective_tax_rate_bp(conn, prod["hsn"], bill_date) if tax_mode == "regular" else 0
        # All retail items are sold at MRP or discount (inclusive of all taxes); GST is never added on top of customer price.
        if tax_mode == "regular" and rate_bp > 0:
            tax_paise = round(gross_paise * rate_bp / (10000 + rate_bp))
            taxable_paise = gross_paise - tax_paise
        else:
            tax_paise = 0
            taxable_paise = gross_paise

        subtotal_paise += taxable_paise
        total_tax_paise += tax_paise
        if prod["staple_group_id"]:
            sold_staple_groups.add(prod["staple_group_id"])

        computed_lines.append(
            {
                "product_id": prod["id"],
                "batch_id": batch["id"],
                "product_name_snapshot": prod["name"],
                "hsn_snapshot": prod["hsn"],
                "qty_bu": qty_bu,
                "unit_price_paise": unit_price_paise,
                "mrp_paise_snapshot": effective_mrp_paise,
                "tax_rate_bp": rate_bp,
                "tax_paise": tax_paise,
                "line_total_paise": gross_paise,
            }
        )

    raw_total_paise = max(0, subtotal_paise + total_tax_paise - req.discount_paise)
    # Rupee round-off (nearest ₹1 = 100 paise)
    rounded_total_paise = round(raw_total_paise / 100) * 100
    roundoff_paise = rounded_total_paise - raw_total_paise

    paid_sum = req.cash_paise + req.upi_paise + req.udhaar_paise
    if paid_sum != rounded_total_paise:
        raise ValueError(
            f"Split payment mismatch: cash ({req.cash_paise}) + upi ({req.upi_paise}) + udhaar ({req.udhaar_paise}) = {paid_sum}, expected {rounded_total_paise}."
        )

    # Soft credit limit check
    if req.udhaar_paise > 0 and household is not None:
        bal_row = conn.execute(
            "SELECT balance_paise FROM v_household_udhaar WHERE household_id = ?",
            (household["id"],),
        ).fetchone()
        current_bal = int(bal_row["balance_paise"]) if bal_row else 0
        limit_paise = int(household["credit_limit_paise"])
        if limit_paise > 0 and current_bal + req.udhaar_paise > limit_paise:
            if not req.owner_override_pin:
                raise PermissionError(
                    f"Credit limit ₹{limit_paise/100:.0f} exceeded (current ₹{current_bal/100:.0f} + ₹{req.udhaar_paise/100:.0f}). Owner PIN override required."
                )
            owners = conn.execute("SELECT pin_hash FROM users WHERE role = 'owner' AND active = 1").fetchall()
            if not any(verify_pin_hash(req.owner_override_pin, o["pin_hash"]) for o in owners):
                raise PermissionError("Invalid Owner override PIN for credit limit.")

    dt_obj = datetime.fromisoformat(now.replace("Z", "+00:00"))
    series_id, bill_no = next_bill_number(conn, "KP", dt_obj)

    cgst_paise = total_tax_paise // 2
    sgst_paise = total_tax_paise - cgst_paise

    cur = conn.execute(
        """
        INSERT INTO bills (
            series_id, bill_no, household_id, buyer_gstin_snapshot, buyer_name_snapshot,
            tax_mode, subtotal_paise, discount_paise, tax_paise, cgst_paise, sgst_paise,
            roundoff_paise, total_paise, cash_paise, upi_paise, udhaar_paise,
            source_nudge_id, status, created_at, by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)
        """,
        (
            series_id,
            bill_no,
            req.household_id,
            household["buyer_gstin"] if household else None,
            household["name"] if household else None,
            tax_mode,
            subtotal_paise,
            req.discount_paise,
            total_tax_paise,
            cgst_paise,
            sgst_paise,
            roundoff_paise,
            rounded_total_paise,
            req.cash_paise,
            req.upi_paise,
            req.udhaar_paise,
            req.source_nudge_id,
            now,
            by_user_id,
        ),
    )
    bill_id = cur.lastrowid

    for cl in computed_lines:
        conn.execute(
            """
            INSERT INTO bill_lines (
                bill_id, product_id, batch_id, product_name_snapshot, hsn_snapshot,
                qty_bu, unit_price_paise, mrp_paise_snapshot, tax_rate_bp, tax_paise, line_total_paise
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                bill_id,
                cl["product_id"],
                cl["batch_id"],
                cl["product_name_snapshot"],
                cl["hsn_snapshot"],
                cl["qty_bu"],
                cl["unit_price_paise"],
                cl["mrp_paise_snapshot"],
                cl["tax_rate_bp"],
                cl["tax_paise"],
                cl["line_total_paise"],
            ),
        )
        conn.execute(
            """
            INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, ref_type, ref_id, at, by_user_id)
            VALUES (?, ?, ?, 'sale', ?, 'bill', ?, ?, ?)
            """,
            (cl["product_id"], cl["batch_id"], -cl["qty_bu"], f"Bill {bill_no}", bill_id, now, by_user_id),
        )

    if req.cash_paise > 0:
        conn.execute(
            "INSERT INTO payments (bill_id, household_id, mode, amount_paise, reference, confirmed_by_user_id, at) VALUES (?, ?, 'cash', ?, ?, ?, ?)",
            (bill_id, req.household_id, req.cash_paise, bill_no, by_user_id, now),
        )
    if req.upi_paise > 0:
        clean_upi_ref = (req.upi_ref or bill_no).strip()[:40]
        clean_utr = (req.upi_utr or "").strip()[:40]
        conn.execute(
            """
            INSERT INTO payments (
                bill_id, household_id, mode, amount_paise, reference,
                upi_ref, utr, reconciled, reconciled_at, reconciled_note,
                confirmed_by_user_id, at
            ) VALUES (?, ?, 'upi', ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                bill_id,
                req.household_id,
                req.upi_paise,
                bill_no,
                clean_upi_ref,
                clean_utr,
                1 if clean_utr else 0,
                now if clean_utr else None,
                "Counter UTR entered" if clean_utr else "",
                by_user_id,
                now,
            ),
        )
    if req.udhaar_paise > 0 and req.household_id is not None:
        conn.execute(
            "INSERT INTO udhaar_ledger (household_id, bill_id, debit_paise, credit_paise, note, at) VALUES (?, ?, ?, 0, ?, ?)",
            (req.household_id, bill_id, req.udhaar_paise, f"Bill {bill_no}", now),
        )

    if req.parked_bill_id is not None:
        conn.execute("DELETE FROM parked_bills WHERE id = ?", (req.parked_bill_id,))

    # Closed-loop attribution for BOTH treatment and holdout arms (PRD v4.0 §8.7)
    if req.household_id is not None and sold_staple_groups:
        open_due = conn.execute(
            """
            SELECT * FROM due_events
            WHERE household_id = ?
              AND outcome IS NULL
              AND date(predicted_date, '-7 days') <= date(?)
              AND date(predicted_date, '+14 days') >= date(?)
            ORDER BY predicted_date DESC
            LIMIT 1
            """,
            (req.household_id, bill_date, bill_date),
        ).fetchone()
        if open_due:
            due_groups = set(json.loads(open_due["groups_json"]))
            if due_groups & sold_staple_groups:
                conn.execute(
                    """
                    UPDATE due_events
                    SET status = 'resolved', outcome = 'bought', outcome_bill_id = ?, resolved_at = ?
                    WHERE id = ?
                    """,
                    (bill_id, now, open_due["id"]),
                )

    return get_bill_detail(conn, bill_id)


def build_whatsapp_receipt_text(bill: dict[str, Any]) -> str:
    store = bill.get("store") or {}
    doc_title = bill.get("document_title") or "TAX INVOICE"
    lines_out = [
        f"*{doc_title}* — *{store.get('name', 'KiranaPulse Store')}*",
        f"Bill No: {bill['bill_no']} | {str(bill.get('created_at', ''))[:16].replace('T', ' ')}",
    ]
    if bill.get("tax_mode") == "composition":
        lines_out.append("_Composition taxable person, not eligible to collect tax on supplies_")
    if bill.get("buyer_name_snapshot"):
        lines_out.append(f"Customer: {bill['buyer_name_snapshot']}")
    lines_out.append("--------------------")
    for ln in bill.get("lines") or []:
        qty_bu = int(ln["qty_bu"])
        bu = ln.get("base_unit") or "count"
        if bu in ("g", "ml"):
            qty_s = f"{qty_bu / 1000:g}{'kg' if bu == 'g' else 'L'}" if qty_bu >= 1000 else f"{qty_bu}{bu}"
        else:
            qty_s = f"{qty_bu} pcs"
        lines_out.append(f"• {ln['product_name_snapshot']} ({qty_s}) — ₹{ln['line_total_paise'] / 100:,.2f}")
    lines_out.append("--------------------")
    mrp_total = int(bill.get("mrp_total_paise") or 0)
    total_savings = int(bill.get("total_savings_paise") or 0)
    if mrp_total > 0 and total_savings > 0:
        lines_out.append(f"MRP Total: ₹{mrp_total / 100:,.2f} | You Saved: ₹{total_savings / 100:,.2f}")
    lines_out.append(f"*Total Payable (Incl. of all taxes): ₹{bill['total_paise'] / 100:,.2f}*")
    if bill.get("tax_mode") == "regular" and bill.get("tax_paise", 0) > 0:
        lines_out.append(f"_Includes GST ₹{bill['tax_paise'] / 100:,.2f} (already in MRP — never charged extra)_")
    parts = []
    if bill.get("cash_paise", 0) > 0:
        parts.append(f"Cash ₹{bill['cash_paise'] / 100:,.0f}")
    if bill.get("upi_paise", 0) > 0:
        parts.append(f"UPI ₹{bill['upi_paise'] / 100:,.0f}")
    if bill.get("udhaar_paise", 0) > 0:
        parts.append(f"Udhaar ₹{bill['udhaar_paise'] / 100:,.0f}")
    if parts:
        lines_out.append("Paid: " + " + ".join(parts))
    if bill.get("upi_utr"):
        lines_out.append(f"UPI UTR: {bill['upi_utr']}")
    elif bill.get("upi_ref") and bill.get("upi_paise", 0) > 0:
        lines_out.append(f"UPI Ref: {bill['upi_ref']}")
    if bill.get("udhaar_paise", 0) > 0 and bill.get("upi_uri"):
        lines_out.append(f"Pay Udhaar via UPI: {bill['upi_uri']}")
    lines_out.append("Dhanyavaad! Phir padharein 🙏")
    return "\n".join(lines_out)


def get_bill_detail(conn: sqlite3.Connection, bill_id: int) -> dict[str, Any]:
    bill = conn.execute(
        """
        SELECT b.*, u.name AS cashier_name,
               h.name AS household_name,
               (SELECT phone FROM household_phones hp WHERE hp.household_id = b.household_id AND hp.is_primary = 1 LIMIT 1) AS buyer_phone
        FROM bills b
        LEFT JOIN users u ON u.id = b.by_user_id
        LEFT JOIN households h ON h.id = b.household_id
        WHERE b.id = ?
        """,
        (bill_id,),
    ).fetchone()
    if not bill:
        raise ValueError(f"Bill {bill_id} not found.")
    lines = [
        dict(r)
        for r in conn.execute(
            """
            SELECT bl.*, p.sell_unit, p.base_qty_bu, p.hindi_name, p.is_loose, sg.base_unit,
                   COALESCE(NULLIF(bl.mrp_paise_snapshot, 0), b.mrp_paise, bl.unit_price_paise) AS effective_mrp_paise,
                   COALESCE((SELECT SUM(rl.qty_bu) FROM return_lines rl WHERE rl.bill_line_id = bl.id), 0) AS returned_qty_bu
            FROM bill_lines bl
            JOIN products p ON p.id = bl.product_id
            LEFT JOIN batches b ON b.id = bl.batch_id
            LEFT JOIN staple_groups sg ON sg.id = p.staple_group_id
            WHERE bl.bill_id = ?
            ORDER BY bl.id ASC
            """,
            (bill_id,),
        ).fetchall()
    ]
    mrp_total_paise = 0
    gross_lines_total_paise = 0
    for ln in lines:
        eff_mrp = max(int(ln.get("effective_mrp_paise") or 0), int(ln.get("unit_price_paise") or 0))
        ln["mrp_paise"] = eff_mrp
        base_qty = max(1, int(ln.get("base_qty_bu") or 1))
        line_mrp = max(int(ln["line_total_paise"]), round((int(ln["qty_bu"]) * eff_mrp) / base_qty))
        ln["line_mrp_paise"] = line_mrp
        ln["line_savings_paise"] = max(0, line_mrp - int(ln["line_total_paise"]))
        mrp_total_paise += line_mrp
        gross_lines_total_paise += int(ln["line_total_paise"])
    returns_rows = [
        dict(r)
        for r in conn.execute(
            """
            SELECT r.*, u.name AS cashier_name
            FROM returns r
            LEFT JOIN users u ON u.id = r.by_user_id
            WHERE r.original_bill_id = ?
            ORDER BY r.id DESC
            """,
            (bill_id,),
        ).fetchall()
    ]
    for ret in returns_rows:
        ret["lines"] = [
            dict(rl)
            for rl in conn.execute(
                """
                SELECT rl.*, bl.product_name_snapshot, p.sell_unit, sg.base_unit
                FROM return_lines rl
                JOIN bill_lines bl ON bl.id = rl.bill_line_id
                JOIN products p ON p.id = rl.product_id
                LEFT JOIN staple_groups sg ON sg.id = p.staple_group_id
                WHERE rl.return_id = ?
                """,
                (ret["id"],),
            ).fetchall()
        ]
    upi_pay = conn.execute(
        "SELECT id, upi_ref, utr, reconciled, reconciled_at, reconciled_note FROM payments WHERE bill_id = ? AND mode = 'upi' ORDER BY id DESC LIMIT 1",
        (bill_id,),
    ).fetchone()

    store = dict(conn.execute("SELECT name, owner_name, address, phone, gstin, upi_vpa, tax_mode, state_code FROM store WHERE id = 1").fetchone())
    out = dict(bill)
    doc_meta = compute_bill_document_meta(out["tax_mode"], lines, out.get("buyer_gstin_snapshot"))
    out.update(doc_meta)
    item_discount_paise = max(0, mrp_total_paise - gross_lines_total_paise)
    out["mrp_total_paise"] = mrp_total_paise
    out["item_discount_paise"] = item_discount_paise
    out["total_savings_paise"] = item_discount_paise + int(out.get("discount_paise") or 0)
    out["lines"] = lines
    out["returns"] = returns_rows
    out["returned_total_paise"] = sum(int(r["total_paise"]) for r in returns_rows)
    out["store"] = store
    out["upi_payment_id"] = int(upi_pay["id"]) if upi_pay else None
    out["upi_ref"] = (upi_pay["upi_ref"] or out["bill_no"]) if upi_pay else (out["bill_no"] if out["upi_paise"] > 0 else "")
    out["upi_utr"] = upi_pay["utr"] if upi_pay else ""
    out["upi_reconciled"] = bool(upi_pay["reconciled"]) if upi_pay else False
    out["upi_reconciled_at"] = upi_pay["reconciled_at"] if upi_pay else None
    out["upi_reconciled_note"] = upi_pay["reconciled_note"] if upi_pay else ""

    if store.get("upi_vpa") and out["total_paise"] > 0:
        upi_amt = out["udhaar_paise"] if out["udhaar_paise"] > 0 else (out["upi_paise"] if out["upi_paise"] > 0 else out["total_paise"])
        tr_ref = out["upi_ref"] or out["bill_no"]
        out["upi_uri"] = build_upi_uri(
            store["upi_vpa"],
            store["name"],
            upi_amt,
            f"Bill {out['bill_no']}",
            tr_ref=tr_ref,
        )
    else:
        out["upi_uri"] = ""
    out["whatsapp_text"] = build_whatsapp_receipt_text(out)
    return out


def create_return(conn: sqlite3.Connection, req: CreateReturnRequest, by_user_id: int) -> dict[str, Any]:
    now = utc_now_iso()
    orig = conn.execute("SELECT * FROM bills WHERE id = ?", (req.original_bill_id,)).fetchone()
    if not orig:
        raise ValueError("Original bill not found.")
    if req.refund_mode == "udhaar_credit" and not orig["household_id"]:
        raise ValueError("Cannot credit udhaar on an unlinked bill.")

    subtotal_paise = 0
    tax_paise = 0
    total_paise = 0
    ret_lines: list[dict[str, Any]] = []

    for rl in req.lines:
        bl = conn.execute(
            "SELECT * FROM bill_lines WHERE id = ? AND bill_id = ?",
            (rl.bill_line_id, orig["id"]),
        ).fetchone()
        if not bl:
            raise ValueError(f"Bill line {rl.bill_line_id} not found on bill {orig['bill_no']}.")
        already_returned = conn.execute(
            "SELECT COALESCE(SUM(qty_bu), 0) FROM return_lines WHERE bill_line_id = ?",
            (bl["id"],),
        ).fetchone()[0]
        if rl.qty_bu + already_returned > bl["qty_bu"]:
            raise ValueError(f"Return qty exceeds remaining sold qty for {bl['product_name_snapshot']}.")

        ratio = rl.qty_bu / bl["qty_bu"]
        line_total = round(bl["line_total_paise"] * ratio)
        line_tax = round(bl["tax_paise"] * ratio)
        subtotal_paise += line_total - line_tax
        tax_paise += line_tax
        total_paise += line_total
        ret_lines.append(
            {
                "bill_line_id": bl["id"],
                "product_id": bl["product_id"],
                "batch_id": bl["batch_id"],
                "qty_bu": rl.qty_bu,
                "tax_paise": line_tax,
                "line_total_paise": line_total,
            }
        )

    _, credit_note_no = next_bill_number(conn, "CN")
    cur = conn.execute(
        """
        INSERT INTO returns (
            credit_note_no, original_bill_id, household_id, refund_mode,
            subtotal_paise, tax_paise, total_paise, reason, created_at, by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            credit_note_no,
            orig["id"],
            orig["household_id"],
            req.refund_mode,
            subtotal_paise,
            tax_paise,
            total_paise,
            req.reason,
            now,
            by_user_id,
        ),
    )
    return_id = cur.lastrowid

    for rl in ret_lines:
        conn.execute(
            """
            INSERT INTO return_lines (return_id, bill_line_id, product_id, batch_id, qty_bu, tax_paise, line_total_paise)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (return_id, rl["bill_line_id"], rl["product_id"], rl["batch_id"], rl["qty_bu"], rl["tax_paise"], rl["line_total_paise"]),
        )
        conn.execute(
            """
            INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, ref_type, ref_id, at, by_user_id)
            VALUES (?, ?, ?, 'return', ?, 'return', ?, ?, ?)
            """,
            (rl["product_id"], rl["batch_id"], rl["qty_bu"], f"Credit Note {credit_note_no}", return_id, now, by_user_id),
        )

    if req.refund_mode == "udhaar_credit" and orig["household_id"]:
        conn.execute(
            "INSERT INTO udhaar_ledger (household_id, bill_id, return_id, debit_paise, credit_paise, note, at) VALUES (?, ?, ?, 0, ?, ?, ?)",
            (orig["household_id"], orig["id"], return_id, total_paise, f"Return {credit_note_no}", now),
        )
    elif req.refund_mode in ("cash", "upi"):
        pmode = "refund_cash" if req.refund_mode == "cash" else "refund_upi"
        conn.execute(
            "INSERT INTO payments (bill_id, household_id, mode, amount_paise, reference, confirmed_by_user_id, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (orig["id"], orig["household_id"], pmode, total_paise, credit_note_no, by_user_id, now),
        )

    # Update bill status
    orig_qty = conn.execute("SELECT COALESCE(SUM(qty_bu), 0) FROM bill_lines WHERE bill_id = ?", (orig["id"],)).fetchone()[0]
    ret_qty = conn.execute(
        "SELECT COALESCE(SUM(rl.qty_bu), 0) FROM return_lines rl JOIN bill_lines bl ON bl.id = rl.bill_line_id WHERE bl.bill_id = ?",
        (orig["id"],),
    ).fetchone()[0]
    new_status = "returned" if ret_qty >= orig_qty else "partial_return"
    conn.execute("UPDATE bills SET status = ? WHERE id = ?", (new_status, orig["id"]))

    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('return', ?, 'create', ?, ?, ?)",
        (str(return_id), json.dumps({"credit_note_no": credit_note_no, "total_paise": total_paise, "refund_mode": req.refund_mode}), now, by_user_id),
    )

    return {
        "id": return_id,
        "credit_note_no": credit_note_no,
        "original_bill_id": orig["id"],
        "refund_mode": req.refund_mode,
        "subtotal_paise": subtotal_paise,
        "tax_paise": tax_paise,
        "total_paise": total_paise,
        "created_at": now,
    }
