from __future__ import annotations

import json
import re
import sqlite3
from datetime import datetime, timezone
from typing import Any

from . import importer

SMALL_MERCHANT_MONTHLY_UPI_LIMIT_PAISE = 100_000 * 100  # ₹1,00,000/month P2PM zero-MDR threshold


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_dt(raw: str, fallback_date: str) -> datetime | None:
    s = (raw or "").strip()
    if not s:
        return None
    cleaned = s.replace("Z", "").replace("T", " ").strip()
    fmts = (
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%d-%m-%Y %H:%M:%S",
        "%d-%m-%Y %H:%M",
        "%d/%m/%Y %H:%M:%S",
        "%d/%m/%Y %H:%M",
        "%Y/%m/%d %H:%M:%S",
        "%Y/%m/%d %H:%M",
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
    )
    for f in fmts:
        try:
            return datetime.strptime(cleaned[:19], f)
        except ValueError:
            continue
    # Time-only e.g. "10:15" or "10:15:00"
    m_time = re.match(r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$", cleaned)
    if m_time:
        try:
            base = datetime.strptime(fallback_date[:10], "%Y-%m-%d")
            return base.replace(hour=int(m_time.group(1)), minute=int(m_time.group(2)), second=int(m_time.group(3) or 0))
        except ValueError:
            return None
    return None


def _list_day_upi_payments(conn: sqlite3.Connection, target_date: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT p.id, p.bill_id, p.household_id, p.mode, p.amount_paise,
               p.reference, p.upi_ref, p.utr, p.reconciled, p.reconciled_at, p.reconciled_note, p.at,
               b.bill_no, b.status AS bill_status,
               COALESCE(h.name, b.buyer_name_snapshot, 'Walk-in Cash') AS customer_name
        FROM payments p
        LEFT JOIN bills b ON b.id = p.bill_id
        LEFT JOIN households h ON h.id = COALESCE(p.household_id, b.household_id)
        WHERE substr(p.at, 1, 10) = ?
          AND (
              p.mode = 'upi'
              OR (p.mode = 'udhaar_settle' AND (p.reference LIKE 'UPI%' OR p.upi_ref != ''))
          )
          AND COALESCE(b.status, 'completed') != 'returned'
        ORDER BY p.at ASC, p.id ASC
        """,
        (target_date[:10],),
    ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        item["reconciled"] = bool(item["reconciled"])
        if not item["upi_ref"]:
            item["upi_ref"] = item["bill_no"] or item["reference"]
        item["source_label"] = item["bill_no"] or f"Udhaar Settle #{item['id']}"
        out.append(item)
    return out


def get_upi_reconciliation_report(conn: sqlite3.Connection, target_date: str | None = None) -> dict[str, Any]:
    d = (target_date or datetime.now(timezone.utc).strftime("%Y-%m-%d"))[:10]
    month_prefix = d[:7]

    payments = _list_day_upi_payments(conn, d)
    expected_paise = sum(int(p["amount_paise"]) for p in payments)
    reconciled_list = [p for p in payments if p["reconciled"]]
    pending_list = [p for p in payments if not p["reconciled"]]

    stmt_rows = [
        dict(r)
        for r in conn.execute(
            """
            SELECT * FROM upi_statement_entries
            WHERE reconcile_date = ?
            ORDER BY id DESC
            LIMIT 200
            """,
            (d,),
        ).fetchall()
    ]
    unmatched_stmt = [s for s in stmt_rows if s["match_status"] == "unmatched_statement"]

    monthly_row = conn.execute(
        """
        SELECT COALESCE(SUM(p.amount_paise), 0) AS month_upi_paise,
               COUNT(*) AS month_upi_count
        FROM payments p
        LEFT JOIN bills b ON b.id = p.bill_id
        WHERE substr(p.at, 1, 7) = ?
          AND (
              p.mode = 'upi'
              OR (p.mode = 'udhaar_settle' AND (p.reference LIKE 'UPI%' OR p.upi_ref != ''))
          )
          AND COALESCE(b.status, 'completed') != 'returned'
        """,
        (month_prefix,),
    ).fetchone()
    monthly_upi_paise = int(monthly_row["month_upi_paise"]) if monthly_row else 0
    monthly_upi_count = int(monthly_row["month_upi_count"]) if monthly_row else 0

    return {
        "date": d,
        "month": month_prefix,
        "summary": {
            "expected_count": len(payments),
            "expected_paise": expected_paise,
            "reconciled_count": len(reconciled_list),
            "reconciled_paise": sum(int(p["amount_paise"]) for p in reconciled_list),
            "pending_count": len(pending_list),
            "pending_paise": sum(int(p["amount_paise"]) for p in pending_list),
            "unmatched_statement_count": len(unmatched_stmt),
            "unmatched_statement_paise": sum(int(s["amount_paise"]) for s in unmatched_stmt),
        },
        "monthly_tracker": {
            "month": month_prefix,
            "received_paise": monthly_upi_paise,
            "txn_count": monthly_upi_count,
            "small_merchant_limit_paise": SMALL_MERCHANT_MONTHLY_UPI_LIMIT_PAISE,
            "pct_of_limit": round(min(999.0, 100.0 * monthly_upi_paise / SMALL_MERCHANT_MONTHLY_UPI_LIMIT_PAISE), 1),
        },
        "payments": payments,
        "statement_entries": stmt_rows,
        "unmatched_statement_entries": unmatched_stmt,
    }


def reconcile_upi_statement(
    conn: sqlite3.Connection,
    target_date: str,
    filename: str,
    content: bytes,
    by_user_id: int,
    dry_run: bool = True,
) -> dict[str, Any]:
    d = target_date[:10]
    headers, records = importer.parse_spreadsheet_bytes(filename, content)
    payments = _list_day_upi_payments(conn, d)

    # Track payments already matched in this batch (or already reconciled by UTR)
    used_payment_ids: set[int] = set()
    by_utr: dict[str, list[dict[str, Any]]] = {}
    for p in payments:
        u = (p.get("utr") or "").strip().lower()
        if u:
            by_utr.setdefault(u, []).append(p)

    now = _now()
    matched_rows: list[dict[str, Any]] = []
    unmatched_rows: list[dict[str, Any]] = []
    skipped_rows: list[dict[str, Any]] = []

    for idx, rec in enumerate(records, start=2):
        status_raw = importer._pick(rec, ("status", "txn_status", "payment_status", "state")).lower()
        if status_raw and any(bad in status_raw for bad in ("fail", "declin", "revers", "pend", "cancel", "expire")):
            skipped_rows.append({"row_no": idx, "reason": f"Ignored non-successful status: {status_raw}"})
            continue
        type_raw = importer._pick(rec, ("type", "dr_cr", "txn_type", "entry_type")).lower()
        if type_raw in ("dr", "debit", "out", "paid"):
            skipped_rows.append({"row_no": idx, "reason": f"Ignored debit row: {type_raw}"})
            continue

        amt_raw = importer._pick(rec, ("amount", "credit", "credit_amount", "paid_amount", "txn_amount", "amount_inr", "amount_rs"))
        amt_val = importer._parse_float(amt_raw)
        if amt_val is None or amt_val <= 0:
            skipped_rows.append({"row_no": idx, "reason": "Missing or non-positive amount"})
            continue
        amt_paise = int(round(amt_val * 100))

        utr = importer._pick(rec, ("utr", "rrn", "utr_no", "utr_number", "bank_ref", "transaction_id", "txn_id", "upi_txn_id"))[:40]
        ref_text = importer._pick(rec, ("reference", "merchant_ref", "order_id", "remarks", "note", "narration", "description", "tr", "tn"))[:120]
        payer = importer._pick(rec, ("payer", "payer_name", "customer", "customer_name", "from", "vpa", "sender"))[:80]
        txn_at_raw = importer._pick(rec, ("date_time", "datetime", "txn_time", "txn_date", "date", "time", "timestamp"))
        txn_dt = _parse_dt(txn_at_raw, d)

        # Candidate pool: payments not yet matched in this upload and matching exact amount
        candidates = [
            p for p in payments
            if p["id"] not in used_payment_ids and int(p["amount_paise"]) == amt_paise
        ]

        chosen: dict[str, Any] | None = None
        match_reason = ""

        # Priority 1: Exact UTR match
        if utr:
            utr_l = utr.lower()
            for c in candidates:
                if (c.get("utr") or "").strip().lower() == utr_l:
                    chosen = c
                    match_reason = "exact_utr"
                    break

        # Priority 2: Bill No or QR UPI Ref (tr) found in statement reference/remarks
        if chosen is None and ref_text:
            ref_u = ref_text.upper()
            for c in candidates:
                bill_no = (c.get("bill_no") or "").upper()
                upi_ref = (c.get("upi_ref") or "").upper()
                if (bill_no and bill_no in ref_u) or (upi_ref and len(upi_ref) >= 5 and upi_ref in ref_u):
                    chosen = c
                    match_reason = "exact_ref"
                    break

        # Priority 3: Exact amount + closest timestamp within ±45 minutes (prefer unreconciled)
        if chosen is None and txn_dt is not None and candidates:
            best_c = None
            best_diff = None
            ordered_cands = sorted(candidates, key=lambda x: (1 if x["reconciled"] else 0, x["id"]))
            for c in ordered_cands:
                c_dt = _parse_dt(c["at"], d)
                if c_dt is None:
                    continue
                diff_min = abs((txn_dt - c_dt).total_seconds()) / 60.0
                if diff_min <= 45 and (best_diff is None or diff_min < best_diff):
                    best_diff = diff_min
                    best_c = c
            if best_c is not None:
                chosen = best_c
                match_reason = f"amount_time (±{int(round(best_diff or 0))}m)"

        # Priority 4: Same-day exact amount (prefer unreconciled)
        if chosen is None and candidates:
            unrec = [c for c in candidates if not c["reconciled"]]
            chosen = unrec[0] if unrec else candidates[0]
            match_reason = "amount_same_day"

        entry_preview = {
            "row_no": idx,
            "txn_at": txn_at_raw,
            "utr": utr,
            "reference": ref_text,
            "payer_name": payer,
            "amount_paise": amt_paise,
            "matched_payment_id": chosen["id"] if chosen else None,
            "matched_bill_no": chosen["source_label"] if chosen else None,
            "matched_customer": chosen["customer_name"] if chosen else None,
            "match_status": "matched" if chosen else "unmatched_statement",
            "match_reason": match_reason if chosen else "No matching UPI bill/settlement found for this amount",
        }

        if chosen is not None:
            used_payment_ids.add(chosen["id"])
            matched_rows.append(entry_preview)
        else:
            unmatched_rows.append(entry_preview)

    if not dry_run:
        # Clear prior imported statement rows for this date before recording fresh run
        conn.execute("DELETE FROM upi_statement_entries WHERE reconcile_date = ?", (d,))
        for m in matched_rows:
            pid = m["matched_payment_id"]
            conn.execute(
                """
                UPDATE payments
                SET utr = CASE WHEN ? != '' THEN ? ELSE utr END,
                    reconciled = 1,
                    reconciled_at = ?,
                    reconciled_note = ?
                WHERE id = ?
                """,
                (m["utr"], m["utr"], now, f"CSV match ({m['match_reason']})", pid),
            )
            conn.execute(
                """
                INSERT INTO upi_statement_entries (
                    reconcile_date, txn_at, utr, reference, payer_name, amount_paise,
                    matched_payment_id, match_status, match_reason, imported_at, by_user_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'matched', ?, ?, ?)
                """,
                (d, m["txn_at"], m["utr"], m["reference"], m["payer_name"], m["amount_paise"], pid, m["match_reason"], now, by_user_id),
            )
        for u in unmatched_rows:
            conn.execute(
                """
                INSERT INTO upi_statement_entries (
                    reconcile_date, txn_at, utr, reference, payer_name, amount_paise,
                    matched_payment_id, match_status, match_reason, imported_at, by_user_id
                ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'unmatched_statement', ?, ?, ?)
                """,
                (d, u["txn_at"], u["utr"], u["reference"], u["payer_name"], u["amount_paise"], u["match_reason"], now, by_user_id),
            )
        conn.execute(
            "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('upi_reconcile', ?, 'import_statement', ?, ?, ?)",
            (
                d,
                json.dumps({"filename": filename, "matched": len(matched_rows), "unmatched_statement": len(unmatched_rows)}),
                now,
                by_user_id,
            ),
        )

    pending_bills = [p for p in payments if p["id"] not in used_payment_ids and not p["reconciled"]]

    return {
        "date": d,
        "filename": filename,
        "dry_run": dry_run,
        "detected_columns": headers,
        "summary": {
            "statement_rows": len(matched_rows) + len(unmatched_rows),
            "matched_count": len(matched_rows),
            "matched_paise": sum(m["amount_paise"] for m in matched_rows),
            "unmatched_statement_count": len(unmatched_rows),
            "unmatched_statement_paise": sum(u["amount_paise"] for u in unmatched_rows),
            "still_pending_bills_count": len(pending_bills),
            "still_pending_bills_paise": sum(int(p["amount_paise"]) for p in pending_bills),
            "skipped_rows": len(skipped_rows),
        },
        "matched": matched_rows,
        "unmatched_statement": unmatched_rows,
        "still_pending_bills": pending_bills,
        "skipped": skipped_rows[:20],
    }


def manual_match_upi_payment(
    conn: sqlite3.Connection,
    payment_id: int,
    utr: str,
    reconciled: bool,
    note: str,
    by_user_id: int,
) -> dict[str, Any]:
    pay = conn.execute("SELECT id, at FROM payments WHERE id = ?", (payment_id,)).fetchone()
    if not pay:
        raise ValueError(f"Payment #{payment_id} not found.")
    now = _now()
    clean_utr = (utr or "").strip()[:40]
    clean_note = (note or "").strip()[:200]
    conn.execute(
        """
        UPDATE payments
        SET utr = CASE WHEN ? != '' THEN ? ELSE utr END,
            reconciled = ?,
            reconciled_at = ?,
            reconciled_note = ?
        WHERE id = ?
        """,
        (clean_utr, clean_utr, 1 if reconciled else 0, now if reconciled else None, clean_note or ("Manual owner verify" if reconciled else ""), payment_id),
    )
    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('payment', ?, 'upi_manual_reconcile', ?, ?, ?)",
        (str(payment_id), json.dumps({"utr": clean_utr, "reconciled": reconciled, "note": clean_note}), now, by_user_id),
    )
    return get_upi_reconciliation_report(conn, str(pay["at"])[:10])
