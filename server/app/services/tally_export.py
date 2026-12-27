from __future__ import annotations

import json
import sqlite3
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from typing import Any

from ..models import TallyConfigUpdateRequest


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _ensure_tally_config(conn: sqlite3.Connection) -> dict[str, Any]:
    conn.execute("INSERT OR IGNORE INTO tally_config (id) VALUES (1)")
    row = dict(conn.execute("SELECT * FROM tally_config WHERE id = 1").fetchone())
    store = conn.execute("SELECT name FROM store WHERE id = 1").fetchone()
    store_name = store["name"] if store else "KiranaPulse Store"
    row["effective_company_name"] = (row.get("company_name") or "").strip() or store_name
    row["include_receipts"] = bool(row["include_receipts"])
    row["include_purchases"] = bool(row["include_purchases"])
    row["include_returns"] = bool(row["include_returns"])
    try:
        row["party_ledger_map"] = json.loads(row.get("party_ledger_map_json") or "{}")
    except Exception:
        row["party_ledger_map"] = {}
    try:
        row["supplier_ledger_map"] = json.loads(row.get("supplier_ledger_map_json") or "{}")
    except Exception:
        row["supplier_ledger_map"] = {}
    return row


def get_tally_config_with_parties(conn: sqlite3.Connection) -> dict[str, Any]:
    cfg = _ensure_tally_config(conn)
    # Include active B2B / udhaar households & suppliers so CA can map names to exact Tally ledgers
    parties = [
        dict(r)
        for r in conn.execute(
            """
            SELECT h.id, h.name, h.buyer_gstin, COALESCE(vu.balance_paise, 0) AS udhaar_paise
            FROM households h
            LEFT JOIN v_household_udhaar vu ON vu.household_id = h.id
            WHERE h.status != 'anonymized'
              AND (COALESCE(vu.balance_paise, 0) > 0 OR (h.buyer_gstin IS NOT NULL AND h.buyer_gstin != ''))
            ORDER BY h.buyer_gstin IS NULL, vu.balance_paise DESC, h.name ASC
            LIMIT 40
            """
        ).fetchall()
    ]
    suppliers = [
        dict(r)
        for r in conn.execute("SELECT id, name, gstin FROM suppliers ORDER BY name ASC LIMIT 40").fetchall()
    ]
    return {
        "config": cfg,
        "mappable_parties": parties,
        "mappable_suppliers": suppliers,
    }


def update_tally_config(
    conn: sqlite3.Connection,
    req: TallyConfigUpdateRequest,
    by_user_id: int,
) -> dict[str, Any]:
    _ensure_tally_config(conn)
    updates: dict[str, Any] = {}
    data = req.model_dump(exclude_none=True)
    for k, v in data.items():
        if k == "party_ledger_map":
            cleaned = {str(pk).strip(): str(pv).strip() for pk, pv in v.items() if str(pk).strip() and str(pv).strip()}
            updates["party_ledger_map_json"] = json.dumps(cleaned)
        elif k == "supplier_ledger_map":
            cleaned = {str(sk).strip(): str(sv).strip() for sk, sv in v.items() if str(sk).strip() and str(sv).strip()}
            updates["supplier_ledger_map_json"] = json.dumps(cleaned)
        elif k in ("include_receipts", "include_purchases", "include_returns"):
            updates[k] = 1 if v else 0
        else:
            updates[k] = v.strip() if isinstance(v, str) else v

    now = _now()
    if updates:
        updates["updated_at"] = now
        cols = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE tally_config SET {cols} WHERE id = 1", [*updates.values()])
        conn.execute(
            "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('tally_config', '1', 'update', ?, ?, ?)",
            (json.dumps(data), now, by_user_id),
        )
    return get_tally_config_with_parties(conn)


def _sales_ledger_for_rate(cfg: dict[str, Any], tax_mode: str, rate_bp: int) -> str:
    mode = (tax_mode or "regular").lower()
    if mode == "composition":
        return cfg["sales_composition_ledger"]
    if mode == "unregistered" or rate_bp == 0:
        return cfg["sales_0_ledger"]
    if rate_bp <= 500:
        return cfg["sales_5_ledger"]
    if rate_bp <= 1800:
        return cfg["sales_18_ledger"]
    return cfg["sales_40_ledger"]


def _add_entry(entries_map: dict[tuple[str, str], int], ledger: str, side: str, amount_paise: int) -> None:
    if amount_paise <= 0 or not ledger:
        return
    key = (ledger, side)
    entries_map[key] = entries_map.get(key, 0) + int(amount_paise)


def _finalize_voucher(
    *,
    voucher_type: str,
    voucher_no: str,
    date_iso: str,
    party_ledger: str,
    narration: str,
    entries_map: dict[tuple[str, str], int],
    roundoff_ledger: str,
    party_gstin: str = "",
    bill_count: int = 1,
    category: str = "",
) -> dict[str, Any]:
    """
    Convert debit/credit buckets into a strictly balanced double-entry voucher.
    Any residual 1-paisa rounding drift is absorbed cleanly into roundoff_ledger.
    """
    total_dr = sum(amt for (_, side), amt in entries_map.items() if side == "dr")
    total_cr = sum(amt for (_, side), amt in entries_map.items() if side == "cr")
    diff = total_dr - total_cr
    if diff > 0:
        _add_entry(entries_map, roundoff_ledger, "cr", diff)
        total_cr += diff
    elif diff < 0:
        _add_entry(entries_map, roundoff_ledger, "dr", -diff)
        total_dr += -diff

    # Order: Dr entries first, then Cr entries
    dr_lines = [
        {"ledger": led, "side": "dr", "amount_paise": amt, "amount": round(amt / 100.0, 2)}
        for (led, side), amt in entries_map.items()
        if side == "dr" and amt > 0
    ]
    cr_lines = [
        {"ledger": led, "side": "cr", "amount_paise": amt, "amount": round(amt / 100.0, 2)}
        for (led, side), amt in entries_map.items()
        if side == "cr" and amt > 0
    ]
    ledger_entries = dr_lines + cr_lines

    return {
        "voucher_type": voucher_type,
        "category": category or voucher_type.lower().replace(" ", "_"),
        "voucher_no": voucher_no,
        "date": date_iso[:10],
        "tally_date": date_iso[:10].replace("-", ""),
        "party_ledger": party_ledger,
        "party_gstin": party_gstin,
        "narration": narration,
        "bill_count": bill_count,
        "total_debit_paise": total_dr,
        "total_credit_paise": total_cr,
        "balanced": total_dr == total_cr and total_dr > 0,
        "ledger_entries": ledger_entries,
    }


def _map_party(cfg: dict[str, Any], raw_name: str | None) -> str:
    n = (raw_name or "").strip()
    if not n:
        return cfg["cash_ledger"]
    return cfg["party_ledger_map"].get(n, n)


def _map_supplier(cfg: dict[str, Any], raw_name: str | None) -> str:
    n = (raw_name or "").strip() or "Cash Supplier"
    return cfg["supplier_ledger_map"].get(n, n)


def _build_single_sales_voucher(
    cfg: dict[str, Any],
    bill: dict[str, Any],
    lines: list[dict[str, Any]],
    category: str,
) -> dict[str, Any]:
    entries: dict[tuple[str, str], int] = {}
    party_name = _map_party(cfg, bill.get("buyer_name_snapshot"))
    if bill["cash_paise"] > 0:
        _add_entry(entries, cfg["cash_ledger"], "dr", int(bill["cash_paise"]))
    if bill["upi_paise"] > 0:
        _add_entry(entries, cfg["upi_bank_ledger"], "dr", int(bill["upi_paise"]))
    if bill["udhaar_paise"] > 0:
        _add_entry(entries, party_name, "dr", int(bill["udhaar_paise"]))
    if bill["discount_paise"] > 0:
        _add_entry(entries, cfg["discount_ledger"], "dr", int(bill["discount_paise"]))
    if bill["roundoff_paise"] < 0:
        _add_entry(entries, cfg["roundoff_ledger"], "dr", -int(bill["roundoff_paise"]))
    elif bill["roundoff_paise"] > 0:
        _add_entry(entries, cfg["roundoff_ledger"], "cr", int(bill["roundoff_paise"]))

    if lines:
        for ln in lines:
            taxable = int(ln["line_total_paise"]) - int(ln["tax_paise"])
            led = _sales_ledger_for_rate(cfg, bill["tax_mode"], int(ln["tax_rate_bp"]))
            _add_entry(entries, led, "cr", taxable)
    else:
        led = _sales_ledger_for_rate(cfg, bill["tax_mode"], 0)
        _add_entry(entries, led, "cr", int(bill["subtotal_paise"]))

    if bill["cgst_paise"] > 0:
        _add_entry(entries, cfg["output_cgst_ledger"], "cr", int(bill["cgst_paise"]))
    if bill["sgst_paise"] > 0:
        _add_entry(entries, cfg["output_sgst_ledger"], "cr", int(bill["sgst_paise"]))

    # Choose primary party ledger for Tally VOUCHER header
    if bill.get("buyer_gstin_snapshot"):
        header_party = party_name
    elif bill["udhaar_paise"] > 0:
        header_party = party_name
    elif bill["upi_paise"] >= bill["cash_paise"] and bill["upi_paise"] > 0:
        header_party = cfg["upi_bank_ledger"]
    else:
        header_party = cfg["cash_ledger"]

    narr_parts = [f"KiranaPulse Bill {bill['bill_no']} ({bill['tax_mode']})"]
    if bill.get("buyer_gstin_snapshot"):
        narr_parts.append(f"B2B GSTIN: {bill['buyer_gstin_snapshot']}")
    return _finalize_voucher(
        voucher_type="Sales",
        voucher_no=bill["bill_no"],
        date_iso=bill["created_at"],
        party_ledger=header_party,
        party_gstin=bill.get("buyer_gstin_snapshot") or "",
        narration=" | ".join(narr_parts),
        entries_map=entries,
        roundoff_ledger=cfg["roundoff_ledger"],
        bill_count=1,
        category=category,
    )


def build_tally_export_dataset(
    conn: sqlite3.Connection,
    period_yyyy_mm: str | None = None,
    mode_override: str | None = None,
    include_receipts: bool | None = None,
    include_purchases: bool | None = None,
    include_returns: bool | None = None,
) -> dict[str, Any]:
    cfg = _ensure_tally_config(conn)
    fp = (period_yyyy_mm or datetime.now(timezone.utc).strftime("%Y-%m"))[:7]
    mode = mode_override if mode_override in ("day_end_consolidated", "bill_by_bill") else cfg["voucher_mode"]
    inc_receipts = cfg["include_receipts"] if include_receipts is None else bool(include_receipts)
    inc_purchases = cfg["include_purchases"] if include_purchases is None else bool(include_purchases)
    inc_returns = cfg["include_returns"] if include_returns is None else bool(include_returns)

    bills = [
        dict(r)
        for r in conn.execute(
            """
            SELECT b.*, COALESCE(h.name, b.buyer_name_snapshot) AS resolved_buyer_name
            FROM bills b
            LEFT JOIN households h ON h.id = b.household_id
            WHERE strftime('%Y-%m', b.created_at) = ?
              AND b.status != 'returned'
            ORDER BY b.created_at ASC, b.id ASC
            """,
            (fp,),
        ).fetchall()
    ]

    bill_ids = [int(b["id"]) for b in bills]
    lines_by_bill: dict[int, list[dict[str, Any]]] = {}
    if bill_ids:
        placeholders = ",".join("?" for _ in bill_ids)
        for ln in conn.execute(f"SELECT * FROM bill_lines WHERE bill_id IN ({placeholders}) ORDER BY id ASC", bill_ids).fetchall():
            lines_by_bill.setdefault(int(ln["bill_id"]), []).append(dict(ln))

    vouchers: list[dict[str, Any]] = []
    counts = {
        "sales_consolidated": 0,
        "sales_b2b": 0,
        "sales_bill_by_bill": 0,
        "receipts": 0,
        "purchases": 0,
        "credit_notes": 0,
    }

    # 1. Sales Vouchers
    if mode == "day_end_consolidated":
        b2c_by_day: dict[str, list[dict[str, Any]]] = {}
        for b in bills:
            b["buyer_name_snapshot"] = b.get("resolved_buyer_name") or b.get("buyer_name_snapshot")
            if (b.get("buyer_gstin_snapshot") or "").strip():
                # B2B invoices MUST remain bill-by-bill for GST / GSTR-1 reconciliation
                vouchers.append(_build_single_sales_voucher(cfg, b, lines_by_bill.get(int(b["id"]), []), "sales_b2b"))
                counts["sales_b2b"] += 1
            else:
                day = str(b["created_at"])[:10]
                b2c_by_day.setdefault(day, []).append(b)

        for day, day_bills in sorted(b2c_by_day.items()):
            entries: dict[tuple[str, str], int] = {}
            tot_cash = 0
            tot_upi = 0
            tot_udhaar = 0
            for b in day_bills:
                tot_cash += int(b["cash_paise"])
                tot_upi += int(b["upi_paise"])
                tot_udhaar += int(b["udhaar_paise"])
                if b["cash_paise"] > 0:
                    _add_entry(entries, cfg["cash_ledger"], "dr", int(b["cash_paise"]))
                if b["upi_paise"] > 0:
                    _add_entry(entries, cfg["upi_bank_ledger"], "dr", int(b["upi_paise"]))
                if b["udhaar_paise"] > 0:
                    _add_entry(entries, _map_party(cfg, b.get("buyer_name_snapshot")), "dr", int(b["udhaar_paise"]))
                if b["discount_paise"] > 0:
                    _add_entry(entries, cfg["discount_ledger"], "dr", int(b["discount_paise"]))
                if b["roundoff_paise"] < 0:
                    _add_entry(entries, cfg["roundoff_ledger"], "dr", -int(b["roundoff_paise"]))
                elif b["roundoff_paise"] > 0:
                    _add_entry(entries, cfg["roundoff_ledger"], "cr", int(b["roundoff_paise"]))

                blines = lines_by_bill.get(int(b["id"]), [])
                if blines:
                    for ln in blines:
                        taxable = int(ln["line_total_paise"]) - int(ln["tax_paise"])
                        led = _sales_ledger_for_rate(cfg, b["tax_mode"], int(ln["tax_rate_bp"]))
                        _add_entry(entries, led, "cr", taxable)
                else:
                    _add_entry(entries, _sales_ledger_for_rate(cfg, b["tax_mode"], 0), "cr", int(b["subtotal_paise"]))

                if b["cgst_paise"] > 0:
                    _add_entry(entries, cfg["output_cgst_ledger"], "cr", int(b["cgst_paise"]))
                if b["sgst_paise"] > 0:
                    _add_entry(entries, cfg["output_sgst_ledger"], "cr", int(b["sgst_paise"]))

            first_no = day_bills[0]["bill_no"]
            last_no = day_bills[-1]["bill_no"]
            header_party = cfg["cash_ledger"] if tot_cash >= tot_upi else cfg["upi_bank_ledger"]
            narr = (
                f"Day-end consolidated B2C sales ({len(day_bills)} bill{'s' if len(day_bills) != 1 else ''}: "
                f"{first_no}" + (f" to {last_no}" if last_no != first_no else "") + ")"
            )
            vouchers.append(
                _finalize_voucher(
                    voucher_type="Sales",
                    voucher_no=f"DAY-{day.replace('-', '')}",
                    date_iso=day,
                    party_ledger=header_party,
                    narration=narr,
                    entries_map=entries,
                    roundoff_ledger=cfg["roundoff_ledger"],
                    bill_count=len(day_bills),
                    category="sales_consolidated",
                )
            )
            counts["sales_consolidated"] += 1
    else:
        for b in bills:
            b["buyer_name_snapshot"] = b.get("resolved_buyer_name") or b.get("buyer_name_snapshot")
            cat = "sales_b2b" if (b.get("buyer_gstin_snapshot") or "").strip() else "sales_bill_by_bill"
            vouchers.append(_build_single_sales_voucher(cfg, b, lines_by_bill.get(int(b["id"]), []), cat))
            counts[cat] += 1

    # 2. Receipt Vouchers (Udhaar settlements)
    if inc_receipts:
        receipts = conn.execute(
            """
            SELECT p.*, COALESCE(h.name, 'Customer') AS household_name
            FROM payments p
            LEFT JOIN households h ON h.id = p.household_id
            WHERE p.mode = 'udhaar_settle'
              AND strftime('%Y-%m', p.at) = ?
            ORDER BY p.at ASC, p.id ASC
            """,
            (fp,),
        ).fetchall()
        for r in receipts:
            amt = int(r["amount_paise"])
            if amt <= 0:
                continue
            is_upi = str(r["reference"] or "").upper().startswith("UPI") or bool(r["upi_ref"]) or bool(r["utr"])
            dest_ledger = cfg["upi_bank_ledger"] if is_upi else cfg["cash_ledger"]
            party_led = _map_party(cfg, r["household_name"])
            entries = {}
            _add_entry(entries, dest_ledger, "dr", amt)
            _add_entry(entries, party_led, "cr", amt)
            ref_info = r["utr"] or r["upi_ref"] or r["reference"] or ""
            narr = f"Udhaar receipt via {'UPI' if is_upi else 'Cash'}" + (f" (Ref: {ref_info})" if ref_info else "")
            vouchers.append(
                _finalize_voucher(
                    voucher_type="Receipt",
                    voucher_no=f"RCPT-{r['id']:05d}",
                    date_iso=r["at"],
                    party_ledger=party_led,
                    narration=narr,
                    entries_map=entries,
                    roundoff_ledger=cfg["roundoff_ledger"],
                    category="receipt",
                )
            )
            counts["receipts"] += 1

    # 3. Purchase Vouchers (Supplier invoices)
    if inc_purchases:
        purchases = conn.execute(
            """
            SELECT p.*, s.name AS supplier_name, s.gstin AS supplier_gstin
            FROM purchases p
            JOIN suppliers s ON s.id = p.supplier_id
            WHERE substr(p.invoice_date, 1, 7) = ?
            ORDER BY p.invoice_date ASC, p.id ASC
            """,
            (fp,),
        ).fetchall()
        for pu in purchases:
            tot = int(pu["total_paise"])
            tax = int(pu["tax_paise"] or 0)
            if tot <= 0:
                continue
            taxable = max(0, tot - tax)
            cgst = tax // 2
            sgst = tax - cgst
            supp_led = _map_supplier(cfg, pu["supplier_name"])
            entries = {}
            _add_entry(entries, cfg["purchase_ledger"], "dr", taxable)
            if cgst > 0:
                _add_entry(entries, cfg["input_cgst_ledger"], "dr", cgst)
            if sgst > 0:
                _add_entry(entries, cfg["input_sgst_ledger"], "dr", sgst)
            _add_entry(entries, supp_led, "cr", tot)
            vouchers.append(
                _finalize_voucher(
                    voucher_type="Purchase",
                    voucher_no=pu["invoice_no"],
                    date_iso=pu["invoice_date"],
                    party_ledger=supp_led,
                    party_gstin=pu["supplier_gstin"] or "",
                    narration=f"Supplier purchase {pu['invoice_no']} from {pu['supplier_name']}",
                    entries_map=entries,
                    roundoff_ledger=cfg["roundoff_ledger"],
                    category="purchase",
                )
            )
            counts["purchases"] += 1

    # 4. Credit Note Vouchers (Sales Returns)
    if inc_returns:
        returns = conn.execute(
            """
            SELECT r.*, b.bill_no AS orig_bill_no, COALESCE(h.name, b.buyer_name_snapshot) AS customer_name,
                   b.buyer_gstin_snapshot
            FROM returns r
            JOIN bills b ON b.id = r.original_bill_id
            LEFT JOIN households h ON h.id = r.household_id
            WHERE strftime('%Y-%m', r.created_at) = ?
            ORDER BY r.created_at ASC, r.id ASC
            """,
            (fp,),
        ).fetchall()
        for ret in returns:
            tot = int(ret["total_paise"])
            tax = int(ret["tax_paise"] or 0)
            if tot <= 0:
                continue
            sub = max(0, tot - tax)
            cgst = tax // 2
            sgst = tax - cgst
            if ret["refund_mode"] == "cash":
                cr_ledger = cfg["cash_ledger"]
            elif ret["refund_mode"] == "upi":
                cr_ledger = cfg["upi_bank_ledger"]
            else:
                cr_ledger = _map_party(cfg, ret["customer_name"])
            entries = {}
            _add_entry(entries, cfg["sales_return_ledger"], "dr", sub)
            if cgst > 0:
                _add_entry(entries, cfg["output_cgst_ledger"], "dr", cgst)
            if sgst > 0:
                _add_entry(entries, cfg["output_sgst_ledger"], "dr", sgst)
            _add_entry(entries, cr_ledger, "cr", tot)
            vouchers.append(
                _finalize_voucher(
                    voucher_type="Credit Note",
                    voucher_no=ret["credit_note_no"],
                    date_iso=ret["created_at"],
                    party_ledger=cr_ledger,
                    party_gstin=ret["buyer_gstin_snapshot"] or "",
                    narration=f"Sales return against {ret['orig_bill_no']} ({ret['refund_mode']})" + (f" - {ret['reason']}" if ret["reason"] else ""),
                    entries_map=entries,
                    roundoff_ledger=cfg["roundoff_ledger"],
                    category="credit_note",
                )
            )
            counts["credit_notes"] += 1

    # Sort all vouchers chronologically
    vouchers.sort(key=lambda v: (v["date"], v["voucher_type"], v["voucher_no"]))

    # Derive required Tally ledger masters with standard Tally parent groups
    ledger_groups: dict[str, str] = {}
    fixed_groups = {
        cfg["cash_ledger"]: "Cash-in-Hand",
        cfg["upi_bank_ledger"]: "Bank Accounts",
        cfg["sales_0_ledger"]: "Sales Accounts",
        cfg["sales_5_ledger"]: "Sales Accounts",
        cfg["sales_18_ledger"]: "Sales Accounts",
        cfg["sales_40_ledger"]: "Sales Accounts",
        cfg["sales_composition_ledger"]: "Sales Accounts",
        cfg["sales_return_ledger"]: "Sales Accounts",
        cfg["output_cgst_ledger"]: "Duties & Taxes",
        cfg["output_sgst_ledger"]: "Duties & Taxes",
        cfg["input_cgst_ledger"]: "Duties & Taxes",
        cfg["input_sgst_ledger"]: "Duties & Taxes",
        cfg["purchase_ledger"]: "Purchase Accounts",
        cfg["discount_ledger"]: "Indirect Expenses",
        cfg["roundoff_ledger"]: "Indirect Expenses",
    }
    for v in vouchers:
        for le in v["ledger_entries"]:
            lname = le["ledger"]
            if lname not in ledger_groups:
                if lname in fixed_groups:
                    ledger_groups[lname] = fixed_groups[lname]
                elif v["voucher_type"] == "Purchase" and lname == v["party_ledger"]:
                    ledger_groups[lname] = "Sundry Creditors"
                else:
                    ledger_groups[lname] = cfg["sundry_debtors_group"]

    ledger_masters = [{"name": name, "parent": parent} for name, parent in sorted(ledger_groups.items())]
    total_dr = sum(v["total_debit_paise"] for v in vouchers)
    total_cr = sum(v["total_credit_paise"] for v in vouchers)

    return {
        "schema": "tallyprime-7.x-json-exchange-v1",
        "generated_at": _now(),
        "company_name": cfg["effective_company_name"],
        "period": fp,
        "voucher_mode": mode,
        "summary": {
            "total_vouchers": len(vouchers),
            "counts": counts,
            "total_debit_paise": total_dr,
            "total_credit_paise": total_cr,
            "all_balanced": total_dr == total_cr and all(v["balanced"] for v in vouchers),
            "ledger_master_count": len(ledger_masters),
        },
        "ledger_masters": ledger_masters,
        "vouchers": vouchers,
    }


def generate_tally_xml(
    conn: sqlite3.Connection,
    period_yyyy_mm: str | None = None,
    mode_override: str | None = None,
    include_masters: bool = True,
) -> str:
    dataset = build_tally_export_dataset(conn, period_yyyy_mm=period_yyyy_mm, mode_override=mode_override)

    root = ET.Element("ENVELOPE")
    header = ET.SubElement(root, "HEADER")
    ET.SubElement(header, "TALLYREQUEST").text = "Import Data"
    body = ET.SubElement(root, "BODY")
    imp = ET.SubElement(body, "IMPORTDATA")
    req_desc = ET.SubElement(imp, "REQUESTDESC")
    ET.SubElement(req_desc, "REPORTNAME").text = "All Masters" if include_masters and not dataset["vouchers"] else "Vouchers"
    static_vars = ET.SubElement(req_desc, "STATICVARIABLES")
    ET.SubElement(static_vars, "SVCURRENTCOMPANY").text = dataset["company_name"]
    req_data = ET.SubElement(imp, "REQUESTDATA")

    if include_masters:
        for lm in dataset["ledger_masters"]:
            msg = ET.SubElement(req_data, "TALLYMESSAGE", {"xmlns:UDF": "TallyUDF"})
            led = ET.SubElement(msg, "LEDGER", {"NAME": lm["name"], "ACTION": "Create"})
            ET.SubElement(led, "NAME").text = lm["name"]
            ET.SubElement(led, "PARENT").text = lm["parent"]

    for v in dataset["vouchers"]:
        msg = ET.SubElement(req_data, "TALLYMESSAGE", {"xmlns:UDF": "TallyUDF"})
        vch = ET.SubElement(msg, "VOUCHER", {"VCHTYPE": v["voucher_type"], "ACTION": "Create"})
        ET.SubElement(vch, "DATE").text = v["tally_date"]
        ET.SubElement(vch, "VOUCHERTYPENAME").text = v["voucher_type"]
        ET.SubElement(vch, "VOUCHERNUMBER").text = v["voucher_no"]
        ET.SubElement(vch, "PARTYLEDGERNAME").text = v["party_ledger"]
        if v.get("party_gstin"):
            ET.SubElement(vch, "PARTYGSTIN").text = v["party_gstin"]
        ET.SubElement(vch, "NARRATION").text = v["narration"]

        for le in v["ledger_entries"]:
            row_el = ET.SubElement(vch, "ALLLEDGERENTRIES.LIST")
            ET.SubElement(row_el, "LEDGERNAME").text = le["ledger"]
            is_dr = le["side"] == "dr"
            ET.SubElement(row_el, "ISDEEMEDPOSITIVE").text = "Yes" if is_dr else "No"
            # Tally XML sign convention: Debit = negative, Credit = positive
            amt_val = le["amount_paise"] / 100.0
            ET.SubElement(row_el, "AMOUNT").text = f"{-amt_val:.2f}" if is_dr else f"{amt_val:.2f}"

    return ET.tostring(root, encoding="unicode", xml_declaration=True)


def generate_tally_json(
    conn: sqlite3.Connection,
    period_yyyy_mm: str | None = None,
    mode_override: str | None = None,
) -> dict[str, Any]:
    """TallyPrime 7.x JSON Data Exchange payload with masters, balanced vouchers & audit metadata."""
    dataset = build_tally_export_dataset(conn, period_yyyy_mm=period_yyyy_mm, mode_override=mode_override)
    tally_messages: list[dict[str, Any]] = []

    for lm in dataset["ledger_masters"]:
        tally_messages.append(
            {
                "metadata": {"type": "Ledger", "action": "Create"},
                "name": lm["name"],
                "parent": lm["parent"],
            }
        )

    for v in dataset["vouchers"]:
        tally_messages.append(
            {
                "metadata": {"type": "Voucher", "vchtype": v["voucher_type"], "action": "Create"},
                "date": v["tally_date"],
                "vouchertypename": v["voucher_type"],
                "vouchernumber": v["voucher_no"],
                "partyledgername": v["party_ledger"],
                **({"partygstin": v["party_gstin"]} if v.get("party_gstin") else {}),
                "narration": v["narration"],
                "allledgerentries": [
                    {
                        "ledgername": le["ledger"],
                        "isdeemedpositive": "Yes" if le["side"] == "dr" else "No",
                        "amount": round((-le["amount_paise"] if le["side"] == "dr" else le["amount_paise"]) / 100.0, 2),
                    }
                    for le in v["ledger_entries"]
                ],
            }
        )

    return {
        "schema": dataset["schema"],
        "generated_at": dataset["generated_at"],
        "company": dataset["company_name"],
        "period": dataset["period"],
        "voucher_mode": dataset["voucher_mode"],
        "summary": dataset["summary"],
        "tallymessage": tally_messages,
    }
