from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from typing import Any

from ..config import DPDP_NOTICE_VERSION


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def update_consent(
    conn: sqlite3.Connection,
    household_id: int,
    purpose: str,
    action: str,
    by_user_id: int,
) -> dict[str, Any]:
    hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    if not hh:
        raise ValueError("Household not found.")
    if hh["status"] == "anonymized":
        raise ValueError("Household has been anonymized.")

    now = _now()
    conn.execute(
        """
        INSERT INTO consents (household_id, purpose, action, notice_version, at, by_user_id)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (household_id, purpose, action, DPDP_NOTICE_VERSION, now, by_user_id),
    )

    if purpose == "wa_reminders":
        new_status = "active" if action == "grant" else "opted_out"
        conn.execute("UPDATE households SET status = ? WHERE id = ?", (new_status, household_id))
        if action == "withdraw":
            conn.execute(
                "UPDATE due_events SET status = 'skipped' WHERE household_id = ? AND status IN ('open', 'snoozed')",
                (household_id,),
            )

    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('consent', ?, ?, ?, ?, ?)",
        (str(household_id), f"{purpose}_{action}", json.dumps({"purpose": purpose, "action": action}), now, by_user_id),
    )

    return {"household_id": household_id, "purpose": purpose, "action": action, "at": now}


def export_household_data(conn: sqlite3.Connection, household_id: int) -> dict[str, Any]:
    hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    if not hh:
        raise ValueError("Household not found.")
    phones = [dict(r) for r in conn.execute("SELECT * FROM household_phones WHERE household_id = ?", (household_id,)).fetchall()]
    consents = [dict(r) for r in conn.execute("SELECT * FROM consents WHERE household_id = ? ORDER BY id DESC", (household_id,)).fetchall()]
    bills = [dict(r) for r in conn.execute("SELECT bill_no, tax_mode, total_paise, udhaar_paise, created_at FROM bills WHERE household_id = ? ORDER BY created_at DESC", (household_id,)).fetchall()]
    bal = conn.execute("SELECT balance_paise FROM v_household_udhaar WHERE household_id = ?", (household_id,)).fetchone()
    return {
        "exported_at": _now(),
        "household": dict(hh),
        "phones": phones,
        "udhaar_balance_paise": int(bal["balance_paise"]) if bal else 0,
        "consents": consents,
        "bills_summary": bills,
    }


class UdhaarOutstandingError(Exception):
    def __init__(self, balance_paise: int):
        self.balance_paise = balance_paise
        super().__init__(
            f"Erasure deferred under DPDP legitimate-use retention: outstanding udhaar balance ₹{balance_paise/100:,.2f} must be settled or written off first."
        )


def erase_household_pii(conn: sqlite3.Connection, household_id: int, by_user_id: int) -> dict[str, Any]:
    """PRD v4.0 §10.2: Lawful DPDP erasure without breaking CGST s.36 72-month retention."""
    hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    if not hh:
        raise ValueError("Household not found.")
    if hh["status"] == "anonymized":
        return {"household_id": household_id, "already_anonymized": True}

    bal_row = conn.execute("SELECT balance_paise FROM v_household_udhaar WHERE household_id = ?", (household_id,)).fetchone()
    bal = int(bal_row["balance_paise"]) if bal_row else 0
    if bal > 0:
        raise UdhaarOutstandingError(bal)

    now = _now()
    # Count B2B vs B2C bills
    b2b_count = conn.execute(
        "SELECT COUNT(*) FROM bills WHERE household_id = ? AND buyer_gstin_snapshot IS NOT NULL AND buyer_gstin_snapshot != ''",
        (household_id,),
    ).fetchone()[0]
    b2c_small_count = conn.execute(
        "SELECT COUNT(*) FROM bills WHERE household_id = ? AND (buyer_gstin_snapshot IS NULL OR buyer_gstin_snapshot = '') AND total_paise < 5000000",
        (household_id,),
    ).fetchone()[0]

    # Anonymize small B2C invoices (< ₹50,000) while keeping invoice numbers and tax totals intact for GST
    conn.execute(
        """
        UPDATE bills
        SET buyer_name_snapshot = 'Walk-in Cash Customer (Anonymized)'
        WHERE household_id = ?
          AND (buyer_gstin_snapshot IS NULL OR buyer_gstin_snapshot = '')
          AND total_paise < 5000000
        """,
        (household_id,),
    )

    # B2B invoices (buyer_gstin_snapshot present) remain intact for 72 months under CGST s.36 / DPDP s.8(7)!
    # Log erasure consent withdrawal before wiping PII
    conn.execute(
        "INSERT INTO consents (household_id, purpose, action, notice_version, at, by_user_id) VALUES (?, 'wa_reminders', 'withdraw', ?, ?, ?)",
        (household_id, DPDP_NOTICE_VERSION, now, by_user_id),
    )

    anon_label = f"HH-{household_id:04d} (Erased)"
    conn.execute(
        """
        UPDATE households
        SET name = ?, family_size = NULL, address_note = '', tags_json = '[]',
            delivery_ok = 0, status = 'anonymized', manual_ration_day = NULL,
            paused_until = NULL, suppress_until = NULL, notes = 'PII erased per DPDP request'
        WHERE id = ?
        """,
        (anon_label, household_id),
    )
    conn.execute("DELETE FROM household_phones WHERE household_id = ?", (household_id,))
    conn.execute("DELETE FROM predictions WHERE household_id = ?", (household_id,))
    conn.execute("UPDATE due_events SET status = 'skipped' WHERE household_id = ? AND status IN ('open', 'snoozed')", (household_id,))
    conn.execute("UPDATE nudges SET message_text = '[ERASED]' WHERE household_id = ?", (household_id,))

    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('household', ?, 'dpdp_erase', ?, ?, ?)",
        (
            str(household_id),
            json.dumps({"b2b_retained_72mo": b2b_count, "b2c_anonymized": b2c_small_count}),
            now,
            by_user_id,
        ),
    )

    return {
        "household_id": household_id,
        "status": "anonymized",
        "anonymized_label": anon_label,
        "b2b_invoices_retained_72mo": int(b2b_count),
        "b2c_invoices_anonymized": int(b2c_small_count),
        "erased_at": now,
    }


def create_breach_incident(
    conn: sqlite3.Connection,
    incident_type: str,
    summary: str,
    affected_count: int,
    by_user_id: int,
) -> dict[str, Any]:
    store = dict(conn.execute("SELECT * FROM store WHERE id = 1").fetchone())
    now = _now()

    checklist = [
        {"step": 1, "title": "Disconnect shop PC from internet & local Wi-Fi immediately", "done": False},
        {"step": 2, "title": "Verify if disk / SQLCipher passphrase could be compromised (if stolen PC, treat as breach)", "done": False},
        {"step": 3, "title": "Restore verified encrypted backup on a clean machine using Recovery Key", "done": False},
        {"step": 4, "title": "Notify Data Protection Board of India without delay (initial + 72-hour detailed report)", "done": False},
        {"step": 5, "title": "Send plain-language Hindi/English notice to affected regular households", "done": False},
    ]

    board_draft = (
        f"DATA PROTECTION BOARD OF INDIA — PERSONAL DATA BREACH INTIMATION (DPDP Act 2023)\n"
        f"Data Fiduciary: {store['name']} (Owner: {store['owner_name']}, Contact: {store['phone']})\n"
        f"Incident Type: {incident_type}\n"
        f"Detected At (UTC): {now}\n"
        f"Estimated Affected Principals: {affected_count}\n"
        f"Summary: {summary}\n"
        f"Mitigation Taken: Local SQLCipher AES-256 encryption enabled; device isolated and backups rotated."
    )

    customer_draft = (
        f"Namaste, {store['name']} ki taraf se zaroori soochana: {now[:10]} ko hamare dukaan computer mein "
        f"ek suraksha ghatna ({incident_type}) hui. Hamara database AES-256 se encrypted tha, phir bhi savdhani ke liye "
        f"aapko bataya ja raha hai. Kisi anjaan payment link par click na karein. Sampark: {store['grievance_contact']}."
    )

    cur = conn.execute(
        """
        INSERT INTO breach_incidents (
            incident_type, summary, affected_count, checklist_json,
            board_notice_draft, customer_notice_draft, created_at, by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (incident_type, summary, affected_count, json.dumps(checklist), board_draft, customer_draft, now, by_user_id),
    )
    inc_id = cur.lastrowid
    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('breach_incident', ?, 'create', ?, ?, ?)",
        (str(inc_id), json.dumps({"incident_type": incident_type, "affected_count": affected_count}), now, by_user_id),
    )
    return {
        "id": inc_id,
        "incident_type": incident_type,
        "summary": summary,
        "affected_count": affected_count,
        "checklist": checklist,
        "board_notice_draft": board_draft,
        "customer_notice_draft": customer_draft,
        "created_at": now,
    }
