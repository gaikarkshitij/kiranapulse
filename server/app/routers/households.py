from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from ..config import DPDP_NOTICE_VERSION
from ..models import (
    BreachCreateRequest,
    ConsentUpdateRequest,
    HouseholdCreateRequest,
    HouseholdMergeRequest,
    HouseholdPhoneAddRequest,
    UdhaarSettleRequest,
)
from ..services import billing, compliance, messaging
from .deps import get_current_user, get_db, require_owner

router = APIRouter(prefix="/api/v1", tags=["households-dpdp"])


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@router.get("/households")
def list_households(
    q: str = "",
    filter: str = "all",
    limit: int = 100,
    conn: sqlite3.Connection = Depends(get_db),
):
    sql = """
        SELECT h.*,
               COALESCE(vu.balance_paise, 0) AS udhaar_paise,
               (SELECT phone FROM household_phones hp WHERE hp.household_id = h.id AND hp.is_primary = 1 LIMIT 1) AS primary_phone,
               (SELECT GROUP_CONCAT(phone, ',') FROM household_phones hp WHERE hp.household_id = h.id) AS all_phones,
               (SELECT COUNT(*) FROM bills b WHERE b.household_id = h.id) AS bill_count,
               (SELECT MAX(created_at) FROM bills b WHERE b.household_id = h.id) AS last_visit_at,
               (SELECT COUNT(*) FROM predictions p WHERE p.household_id = h.id AND p.method = 'ration') AS ration_count,
               (SELECT COUNT(*) FROM predictions p WHERE p.household_id = h.id AND p.status = 'possible_leakage') AS leakage_count
        FROM households h
        LEFT JOIN v_household_udhaar vu ON vu.household_id = h.id
        WHERE 1=1
    """
    params: list = []
    if q.strip():
        like = f"%{q.strip()}%"
        sql += """
            AND (
                h.name LIKE ?
                OR EXISTS (SELECT 1 FROM household_phones hp WHERE hp.household_id = h.id AND hp.phone LIKE ?)
            )
        """
        params.extend([like, like])

    if filter == "udhaar":
        sql += " AND COALESCE(vu.balance_paise, 0) > 0"
    elif filter == "opted_out":
        sql += " AND h.status = 'opted_out'"
    elif filter == "b2b":
        sql += " AND h.buyer_gstin IS NOT NULL AND h.buyer_gstin != ''"

    sql += " ORDER BY bill_count DESC, h.id ASC LIMIT ?"
    params.append(limit)
    rows = conn.execute(sql, params).fetchall()
    items = []
    for r in rows:
        item = dict(r)
        item["tags"] = json.loads(item["tags_json"])
        item["phones"] = item["all_phones"].split(",") if item["all_phones"] else []
        if filter == "ration" and item["ration_count"] == 0:
            continue
        if filter == "leaking" and item["leakage_count"] == 0:
            continue
        items.append(item)
    return {"households": items}


@router.get("/households/lookup-last4")
def lookup_by_last4(digits: str, conn: sqlite3.Connection = Depends(get_db)):
    clean = "".join(ch for ch in digits if ch.isdigit())
    if len(clean) < 2:
        return {"matches": []}
    rows = conn.execute(
        """
        SELECT h.id, h.name, h.lang, h.status, h.credit_limit_paise, h.buyer_gstin,
               hp.phone, hp.label, COALESCE(vu.balance_paise, 0) AS udhaar_paise
        FROM household_phones hp
        JOIN households h ON h.id = hp.household_id
        LEFT JOIN v_household_udhaar vu ON vu.household_id = h.id
        WHERE hp.phone LIKE ? AND h.status != 'anonymized'
        LIMIT 10
        """,
        (f"%{clean}",),
    ).fetchall()
    return {"matches": [dict(r) for r in rows]}


@router.get("/households/top-regulars")
def top_regulars(limit: int = 20, conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute(
        """
        SELECT h.id, h.name, h.lang, h.status,
               (SELECT phone FROM household_phones hp WHERE hp.household_id = h.id AND hp.is_primary = 1 LIMIT 1) AS primary_phone,
               COALESCE(vu.balance_paise, 0) AS udhaar_paise,
               COUNT(b.id) AS bill_count
        FROM households h
        LEFT JOIN bills b ON b.household_id = h.id
        LEFT JOIN v_household_udhaar vu ON vu.household_id = h.id
        WHERE h.status != 'anonymized'
        GROUP BY h.id
        ORDER BY bill_count DESC, h.id ASC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()
    return {"regulars": [dict(r) for r in rows]}


@router.post("/households")
def create_household(req: HouseholdCreateRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(get_current_user)):
    phone_clean = "".join(ch for ch in req.primary_phone if ch.isdigit())[-10:]
    if len(phone_clean) < 10:
        raise HTTPException(status_code=400, detail="Enter a valid 10-digit mobile number.")
    dup = conn.execute("SELECT household_id FROM household_phones WHERE phone = ?", (phone_clean,)).fetchone()
    if dup:
        raise HTTPException(status_code=409, detail=f"Phone {phone_clean} is already registered to household #{dup['household_id']}.")

    now = _now()
    status = "active" if req.wa_reminders_opt_in else "opted_out"
    cur = conn.execute(
        """
        INSERT INTO households (
            name, family_size, lang, address_note, credit_limit_paise, tags_json,
            delivery_ok, buyer_gstin, status, manual_ration_day, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            req.name, req.family_size, req.lang, req.address_note, req.credit_limit_paise,
            json.dumps(req.tags), 1 if req.delivery_ok else 0, req.buyer_gstin or None,
            status, req.manual_ration_day, req.notes, now,
        ),
    )
    hh_id = cur.lastrowid
    conn.execute(
        "INSERT INTO household_phones (phone, household_id, is_primary, label) VALUES (?, ?, 1, 'primary')",
        (phone_clean, hh_id),
    )
    for idx, ap in enumerate(req.alt_phones):
        ap_clean = "".join(ch for ch in ap if ch.isdigit())[-10:]
        if len(ap_clean) == 10 and ap_clean != phone_clean:
            conn.execute(
                "INSERT OR IGNORE INTO household_phones (phone, household_id, is_primary, label) VALUES (?, ?, 0, ?)",
                (ap_clean, hh_id, f"family-{idx+1}"),
            )

    if req.billing_notice_ack:
        conn.execute(
            "INSERT INTO consents (household_id, purpose, action, notice_version, at, by_user_id) VALUES (?, 'billing_notice', 'grant', ?, ?, ?)",
            (hh_id, DPDP_NOTICE_VERSION, now, user["id"]),
        )
    conn.execute(
        "INSERT INTO consents (household_id, purpose, action, notice_version, at, by_user_id) VALUES (?, 'wa_reminders', ?, ?, ?, ?)",
        (hh_id, "grant" if req.wa_reminders_opt_in else "withdraw", DPDP_NOTICE_VERSION, now, user["id"]),
    )
    return get_household_detail(hh_id, conn)


@router.get("/households/{household_id}")
def get_household_detail(household_id: int, conn: sqlite3.Connection = Depends(get_db)):
    hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    if not hh:
        raise HTTPException(status_code=404, detail="Household not found.")
    item = dict(hh)
    item["tags"] = json.loads(item["tags_json"])
    phones = [dict(r) for r in conn.execute("SELECT * FROM household_phones WHERE household_id = ? ORDER BY is_primary DESC", (household_id,)).fetchall()]
    bal = conn.execute("SELECT balance_paise FROM v_household_udhaar WHERE household_id = ?", (household_id,)).fetchone()
    consents = [dict(r) for r in conn.execute("SELECT * FROM consents WHERE household_id = ? ORDER BY id DESC", (household_id,)).fetchall()]
    bills = [dict(r) for r in conn.execute("SELECT * FROM bills WHERE household_id = ? ORDER BY created_at DESC LIMIT 25", (household_id,)).fetchall()]
    ledger = [dict(r) for r in conn.execute("SELECT * FROM udhaar_ledger WHERE household_id = ? ORDER BY id DESC LIMIT 30", (household_id,)).fetchall()]
    nudges = [dict(r) for r in conn.execute("SELECT * FROM nudges WHERE household_id = ? ORDER BY sent_at DESC LIMIT 20", (household_id,)).fetchall()]
    preds = [
        dict(r)
        for r in conn.execute(
            """
            SELECT p.*, sg.canonical_name, sg.hindi_name, sg.base_unit
            FROM predictions p
            JOIN staple_groups sg ON sg.id = p.staple_group_id
            WHERE p.household_id = ?
            ORDER BY CASE p.status WHEN 'due' THEN 1 WHEN 'possible_leakage' THEN 2 WHEN 'ok' THEN 3 ELSE 4 END
            """,
            (household_id,),
        ).fetchall()
    ]
    for p in preds:
        p["history"] = json.loads(p["history_json"])

    return {
        "household": item,
        "phones": phones,
        "udhaar_balance_paise": int(bal["balance_paise"]) if bal else 0,
        "consents": consents,
        "bills": bills,
        "udhaar_ledger": ledger,
        "nudges": nudges,
        "predictions": preds,
    }


@router.post("/households/{household_id}/phones")
def add_household_phone(household_id: int, req: HouseholdPhoneAddRequest, conn: sqlite3.Connection = Depends(get_db)):
    phone_clean = "".join(ch for ch in req.phone if ch.isdigit())[-10:]
    if len(phone_clean) < 10:
        raise HTTPException(status_code=400, detail="Enter a valid 10-digit number.")
    existing = conn.execute("SELECT household_id FROM household_phones WHERE phone = ?", (phone_clean,)).fetchone()
    if existing:
        raise HTTPException(status_code=409, detail=f"Number already linked to household #{existing['household_id']}.")
    conn.execute(
        "INSERT INTO household_phones (phone, household_id, is_primary, label) VALUES (?, ?, 0, ?)",
        (phone_clean, household_id, req.label),
    )
    return {"added": phone_clean}


@router.post("/households/merge")
def merge_households(req: HouseholdMergeRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    if req.source_household_id == req.target_household_id:
        raise HTTPException(status_code=400, detail="Source and target households must be different.")
    src = conn.execute("SELECT * FROM households WHERE id = ?", (req.source_household_id,)).fetchone()
    tgt = conn.execute("SELECT * FROM households WHERE id = ?", (req.target_household_id,)).fetchone()
    if not src or not tgt:
        raise HTTPException(status_code=404, detail="Source or target household not found.")

    now = _now()
    conn.execute("UPDATE household_phones SET household_id = ?, is_primary = 0 WHERE household_id = ?", (req.target_household_id, req.source_household_id))
    for tbl in ("bills", "payments", "udhaar_ledger", "returns", "nudges", "orders", "consents"):
        conn.execute(f"UPDATE {tbl} SET household_id = ? WHERE household_id = ?", (req.target_household_id, req.source_household_id))
    conn.execute("DELETE FROM predictions WHERE household_id = ?", (req.source_household_id,))
    conn.execute("DELETE FROM due_events WHERE household_id = ?", (req.source_household_id,))
    conn.execute("DELETE FROM household_prediction_overrides WHERE household_id = ?", (req.source_household_id,))
    conn.execute("DELETE FROM households WHERE id = ?", (req.source_household_id,))

    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('household', ?, 'merge', ?, ?, ?)",
        (str(req.target_household_id), json.dumps({"merged_source_id": req.source_household_id, "source_name": src["name"]}), now, user["id"]),
    )
    return get_household_detail(req.target_household_id, conn)


@router.post("/households/{household_id}/udhaar-settle")
def settle_udhaar(household_id: int, req: UdhaarSettleRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    bal_row = conn.execute("SELECT balance_paise FROM v_household_udhaar WHERE household_id = ?", (household_id,)).fetchone()
    if not bal_row:
        raise HTTPException(status_code=404, detail="Household not found.")
    now = _now()
    clean_ref_in = (req.reference or "").strip()[:40]
    ref = f"UPI-{clean_ref_in}" if req.mode == "upi" else (clean_ref_in or "CASH-SETTLE")
    upi_ref = f"UDH-{household_id}-{now[5:10].replace('-', '')}" if req.mode == "upi" else ""
    utr = clean_ref_in if (req.mode == "upi" and len(clean_ref_in) >= 6) else ""
    pcur = conn.execute(
        """
        INSERT INTO payments (
            household_id, mode, amount_paise, reference, upi_ref, utr,
            reconciled, reconciled_at, reconciled_note, confirmed_by_user_id, at
        ) VALUES (?, 'udhaar_settle', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            household_id,
            req.amount_paise,
            ref,
            upi_ref,
            utr,
            1 if utr else 0,
            now if utr else None,
            "Udhaar settle UTR" if utr else "",
            user["id"],
            now,
        ),
    )
    conn.execute(
        "INSERT INTO udhaar_ledger (household_id, payment_id, debit_paise, credit_paise, note, at) VALUES (?, ?, 0, ?, ?, ?)",
        (household_id, pcur.lastrowid, req.amount_paise, f"Udhaar settlement ({req.mode.upper()})", now),
    )
    new_bal = conn.execute("SELECT balance_paise FROM v_household_udhaar WHERE household_id = ?", (household_id,)).fetchone()["balance_paise"]
    return {"household_id": household_id, "settled_paise": req.amount_paise, "new_balance_paise": int(new_bal)}


@router.post("/households/{household_id}/udhaar-reminder")
def generate_udhaar_reminder(household_id: int, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(get_current_user)):
    store = dict(conn.execute("SELECT * FROM store WHERE id = 1").fetchone())
    hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    phone = conn.execute("SELECT phone FROM household_phones WHERE household_id = ? ORDER BY is_primary DESC LIMIT 1", (household_id,)).fetchone()
    bal = conn.execute("SELECT balance_paise FROM v_household_udhaar WHERE household_id = ?", (household_id,)).fetchone()
    if not hh or not phone:
        raise HTTPException(status_code=404, detail="Household or phone not found.")
    bal_p = int(bal["balance_paise"]) if bal else 0
    upi_link = billing.build_upi_uri(store["upi_vpa"], store["name"], max(100, bal_p), "Udhaar Payment") if store["upi_vpa"] else ""
    _, msg = messaging.render_template(
        store_name=store["name"],
        customer_name=hh["name"],
        basket_items=[],
        language=hh["lang"] or "hindi",
        kind="udhaar",
        udhaar_paise=bal_p,
        upi_link=upi_link,
    )
    return {
        "message_text": msg,
        "links": messaging.build_whatsapp_links(phone["phone"], msg),
    }


@router.post("/households/{household_id}/consents")
def update_household_consent(household_id: int, req: ConsentUpdateRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(get_current_user)):
    try:
        return compliance.update_consent(conn, household_id, req.purpose, req.action, user["id"])
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/households/{household_id}/export")
def export_household(household_id: int, conn: sqlite3.Connection = Depends(get_db)):
    try:
        return compliance.export_household_data(conn, household_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/households/{household_id}/erase")
def erase_household(household_id: int, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    try:
        return compliance.erase_household_pii(conn, household_id, user["id"])
    except compliance.UdhaarOutstandingError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/compliance/breaches")
def list_breaches(conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    rows = conn.execute("SELECT * FROM breach_incidents ORDER BY id DESC").fetchall()
    out = []
    for r in rows:
        item = dict(r)
        item["checklist"] = json.loads(item["checklist_json"])
        out.append(item)
    return {"incidents": out}


@router.post("/compliance/breaches")
def create_breach(req: BreachCreateRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    return compliance.create_breach_incident(conn, req.incident_type, req.summary, req.affected_count, user["id"])
