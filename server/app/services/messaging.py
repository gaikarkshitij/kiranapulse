from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote


def _format_qty(qty_bu: int, base_unit: str) -> str:
    if base_unit in ("g", "ml"):
        if qty_bu >= 1000:
            val = qty_bu / 1000.0
            unit = "kg" if base_unit == "g" else "L"
            return f"{val:g} {unit}"
        return f"{qty_bu} {base_unit}"
    return f"{qty_bu} pcs"


def format_basket_summary(basket_items: list[dict[str, Any]], lang: str = "hindi") -> str:
    parts = []
    for item in basket_items:
        name = item.get("hindi_name") if lang == "hindi" and item.get("hindi_name") else item.get("canonical_name", "Item")
        qty_str = _format_qty(int(item.get("suggested_qty_bu", item.get("last_qty_bu", 1000))), item.get("base_unit", "g"))
        parts.append(f"{name} ({qty_str})")
    return ", ".join(parts)


def render_template(
    store_name: str,
    customer_name: str,
    basket_items: list[dict[str, Any]],
    language: str = "hindi",
    kind: str = "replenishment",
    delivery_enabled: bool = True,
    udhaar_paise: int = 0,
    upi_link: str = "",
) -> tuple[str, str]:
    basket_str = format_basket_summary(basket_items, language)

    if kind == "udhaar":
        rupees = f"₹{udhaar_paise / 100:,.0f}"
        msg = (
            f"Namaste {customer_name} ji 🙏 {store_name} mein aapka baaki hisaab {rupees} hai. "
            f"Aap UPI se bhej sakte hain: {upi_link or 'dukaan ke QR par'}. Dhanyavaad."
        )
        return "udhaar_hi", msg

    if kind == "winback":
        if language == "english":
            msg = (
                f"Hello {customer_name}, warm greetings from {store_name}. "
                f"We haven't seen you in a while — hope everything is well! Let us know if you need {basket_str or 'any groceries'}. "
                f"(Reply STOP to opt out)"
            )
            return "winback_en", msg
        msg = (
            f"Namaste {customer_name} ji, {store_name} se. Kaafi din se aapse mulaqat nahi hui — sab theek? "
            f"Agar {basket_str or 'ghar ka koi bhi samaan'} chahiye ho to bata dijiye. (Messages band karne ke liye STOP likhein)"
        )
        return "winback_hi", msg

    # Replenishment templates (PRD v4.0 §9.3 — delivery text appears ONLY if delivery_enabled)
    if language == "english":
        if delivery_enabled:
            msg = (
                f"Hello {customer_name}, from {store_name}. Based on your regular cycle, {basket_str} may be running low soon. "
                f"Shall we deliver tomorrow morning? Simply reply YES. Reply STOP to opt out."
            )
            return "replenishment_delivery_en", msg
        msg = (
            f"Hello {customer_name}, from {store_name}. Your regular {basket_str} may be running low soon — we have fresh stock ready at the counter. "
            f"Reply STOP to opt out."
        )
        return "replenishment_counter_en", msg

    if language == "marathi":
        if delivery_enabled:
            msg = (
                f"Namaskar {customer_name} ji 🙏 {store_name} madhun. Aaplya gharchya {basket_str} sampat aale asel. "
                f"Udya sakali pathavu ka? Fakt 'HO' reply kara. Messages band karnyasathi 'STOP' liha."
            )
            return "replenishment_delivery_mr", msg
        msg = (
            f"Namaskar {customer_name} ji 🙏 {store_name} madhun. Aaple {basket_str} sampat aale asel — dukanat tayar thevle aahe. "
            f"Messages band karnyasathi 'STOP' liha."
        )
        return "replenishment_counter_mr", msg

    if language == "telugu":
        if delivery_enabled:
            msg = (
                f"Namaskaram {customer_name} garu 🙏 {store_name} nundi. Mee intlo {basket_str} aipoyela undi. "
                f"Repu udayam pampinchamantara? 'YES' ani reply cheyandi. Messages aapadaniki 'STOP' ani pampandi."
            )
            return "replenishment_delivery_te", msg
        msg = (
            f"Namaskaram {customer_name} garu 🙏 {store_name} nundi. Mee {basket_str} aipoyela undi — shop lo ready ga undi. "
            f"Messages aapadaniki 'STOP' ani pampandi."
        )
        return "replenishment_counter_te", msg

    # Default Hindi / Hinglish
    if delivery_enabled:
        msg = (
            f"Namaste {customer_name} ji 🙏 {store_name} se. Hisaab se aapke ghar ka {basket_str} jaldi khatam ho sakta hai. "
            f"Kal subah bhijwa dein? Bas \"Haan\" likh dijiye. Messages band karne ke liye \"STOP\" likhein."
        )
        return "replenishment_delivery_hi", msg
    msg = (
        f"Namaste {customer_name} ji 🙏 {store_name} se. Aapka {basket_str} jaldi khatam hone wala hoga — "
        f"dukaan par taiyaar rakha hai. Messages band karne ke liye \"STOP\" likhein."
    )
    return "replenishment_counter_hi", msg


def build_whatsapp_links(phone_10: str, message_text: str) -> dict[str, str]:
    digits = "".join(ch for ch in phone_10 if ch.isdigit())
    if len(digits) == 10:
        digits = "91" + digits
    encoded = quote(message_text)
    return {
        "whatsapp_desktop_uri": f"whatsapp://send?phone={digits}&text={encoded}",
        "wa_me_url": f"https://wa.me/{digits}?text={encoded}",
    }


def is_quiet_hours_active(store: sqlite3.Row, local_hour: int | None = None) -> bool:
    if int(store["quiet_override_for_demo"]) == 1:
        return False
    hr = local_hour if local_hour is not None else datetime.now().hour
    start = int(store["quiet_start_hour"])
    end = int(store["quiet_end_hour"])
    if start > end:
        return hr >= start or hr < end
    return start <= hr < end


def check_guardrails(
    conn: sqlite3.Connection,
    household_id: int,
    kind: str = "replenishment",
    local_hour: int | None = None,
) -> dict[str, Any]:
    store = conn.execute("SELECT * FROM store WHERE id = 1").fetchone()
    hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    if not hh:
        return {"allowed": False, "reason": "Household not found."}
    if hh["status"] != "active":
        return {"allowed": False, "reason": f"Household status is '{hh['status']}' (opted out or anonymized)."}

    # Check consent log for wa_reminders
    if kind in ("replenishment", "winback"):
        consent = conn.execute(
            "SELECT action FROM consents WHERE household_id = ? AND purpose = 'wa_reminders' ORDER BY id DESC LIMIT 1",
            (household_id,),
        ).fetchone()
        if not consent or consent["action"] != "grant":
            return {"allowed": False, "reason": "No active WhatsApp reminder opt-in consent recorded."}

        if is_quiet_hours_active(store, local_hour):
            return {
                "allowed": False,
                "reason": f"Quiet hours active ({store['quiet_start_hour']:02d}:00–{store['quiet_end_hour']:02d}:00). Enable Demo Override in Queue/Settings to test at night.",
                "quiet_hours_blocked": True,
            }

        # Hard frequency caps: <=1 per min_days (14d) AND <= max_nudges_per_month (2)
        min_days = int(store["min_days_between_nudges"])
        max_month = int(store["max_nudges_per_month"])

        recent_nudge = conn.execute(
            """
            SELECT sent_at FROM nudges
            WHERE household_id = ?
              AND kind IN ('replenishment', 'winback')
              AND date(sent_at) >= date('now', ?)
            ORDER BY sent_at DESC LIMIT 1
            """,
            (household_id, f"-{min_days} days"),
        ).fetchone()
        if recent_nudge:
            return {"allowed": False, "reason": f"14-day household cap reached (last sent {recent_nudge['sent_at'][:10]})."}

        month_count = conn.execute(
            """
            SELECT COUNT(*) FROM nudges
            WHERE household_id = ?
              AND kind IN ('replenishment', 'winback')
              AND strftime('%Y-%m', sent_at) = strftime('%Y-%m', 'now')
            """,
            (household_id,),
        ).fetchone()[0]
        if month_count >= max_month:
            return {"allowed": False, "reason": f"Monthly cap ({max_month}/month) reached for this household."}

        # Non-responder suppression (3 consecutive unanswered replenishment nudges)
        last3 = conn.execute(
            """
            SELECT de.outcome
            FROM nudges n
            JOIN due_events de ON de.id = n.due_event_id
            WHERE n.household_id = ? AND n.kind = 'replenishment'
            ORDER BY n.sent_at DESC
            LIMIT 3
            """,
            (household_id,),
        ).fetchall()
        if len(last3) == 3 and all(r["outcome"] == "missed" for r in last3):
            return {"allowed": False, "reason": "Auto-suppressed after 3 consecutive unanswered reminders (WhatsApp spam protection)."}

    else:
        # Udhaar reminder: max 1 per 7 days
        recent_u = conn.execute(
            """
            SELECT sent_at FROM nudges
            WHERE household_id = ? AND kind = 'udhaar' AND date(sent_at) >= date('now', '-7 days')
            LIMIT 1
            """,
            (household_id,),
        ).fetchone()
        if recent_u:
            return {"allowed": False, "reason": "Udhaar reminder already sent within last 7 days."}

    return {"allowed": True, "reason": "ok"}


def get_weekly_send_stats(conn: sqlite3.Connection) -> dict[str, Any]:
    sent_7d = conn.execute(
        "SELECT COUNT(*) FROM nudges WHERE date(sent_at) >= date('now', '-7 days')"
    ).fetchone()[0]
    store = conn.execute("SELECT quiet_start_hour, quiet_end_hour, quiet_override_for_demo FROM store WHERE id = 1").fetchone()
    return {
        "sent_last_7_days": int(sent_7d),
        "weekly_soft_limit": 150,
        "approaching_limit": sent_7d >= 120,
        "quiet_hours_active": is_quiet_hours_active(store),
        "quiet_override_for_demo": bool(store["quiet_override_for_demo"]),
    }


def get_morning_queue(conn: sqlite3.Connection) -> dict[str, Any]:
    store = dict(conn.execute("SELECT * FROM store WHERE id = 1").fetchone())
    # Show only TREATMENT arm open/snoozed due_events (holdout is silently withheld!)
    rows = conn.execute(
        """
        SELECT
            de.*,
            h.name AS household_name,
            h.lang AS household_lang,
            h.delivery_ok,
            h.status AS household_status,
            hp.phone AS primary_phone,
            COALESCE(vu.balance_paise, 0) AS udhaar_paise
        FROM due_events de
        JOIN households h ON h.id = de.household_id
        LEFT JOIN household_phones hp ON hp.household_id = h.id AND hp.is_primary = 1
        LEFT JOIN v_household_udhaar vu ON vu.household_id = h.id
        WHERE de.arm = 'treatment'
          AND de.status IN ('open', 'snoozed')
          AND h.status = 'active'
        ORDER BY
            CASE de.confidence WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END,
            de.predicted_date ASC
        """
    ).fetchall()

    items: list[dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        basket = json.loads(item["basket_json"])
        item["basket"] = basket
        tpl_id, default_msg = render_template(
            store_name=store["name"],
            customer_name=item["household_name"],
            basket_items=basket,
            language=item["household_lang"] or "hindi",
            kind="replenishment",
            delivery_enabled=bool(store["delivery_enabled"] and item["delivery_ok"]),
        )
        item["default_template_id"] = tpl_id
        item["default_message"] = default_msg
        item["guardrail"] = check_guardrails(conn, item["household_id"], "replenishment")
        # Include recent prediction basis for "Why this suggestion?"
        preds = [
            dict(p)
            for p in conn.execute(
                """
                SELECT p.*, sg.canonical_name, sg.hindi_name, sg.base_unit
                FROM predictions p
                JOIN staple_groups sg ON sg.id = p.staple_group_id
                WHERE p.household_id = ? AND p.status = 'due'
                """,
                (item["household_id"],),
            ).fetchall()
        ]
        for pr in preds:
            pr["history"] = json.loads(pr["history_json"])
        item["prediction_basis"] = preds
        items.append(item)

    holdout_count = conn.execute(
        "SELECT COUNT(*) FROM due_events WHERE arm = 'holdout' AND status = 'open'"
    ).fetchone()[0]

    return {
        "queue": items,
        "hidden_holdout_count": int(holdout_count),
        "weekly_stats": get_weekly_send_stats(conn),
    }


def record_sent_nudge(
    conn: sqlite3.Connection,
    household_id: int,
    message_text: str,
    kind: str = "replenishment",
    due_event_id: int | None = None,
    template_id: str = "custom",
    ai_crafted: bool = False,
    by_user_id: int = 1,
) -> dict[str, Any]:
    guard = check_guardrails(conn, household_id, kind)
    if not guard["allowed"]:
        raise PermissionError(guard["reason"])

    phone_row = conn.execute(
        "SELECT phone FROM household_phones WHERE household_id = ? ORDER BY is_primary DESC LIMIT 1",
        (household_id,),
    ).fetchone()
    if not phone_row:
        raise ValueError("Household has no phone number.")

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    cur = conn.execute(
        """
        INSERT INTO nudges (due_event_id, household_id, kind, template_id, message_text, channel, ai_crafted, sent_at, by_user_id)
        VALUES (?, ?, ?, ?, ?, 'wa_deeplink', ?, ?, ?)
        """,
        (due_event_id, household_id, kind, template_id, message_text, 1 if ai_crafted else 0, now, by_user_id),
    )
    nudge_id = cur.lastrowid

    if due_event_id is not None:
        conn.execute("UPDATE due_events SET status = 'sent' WHERE id = ?", (due_event_id,))

    links = build_whatsapp_links(phone_row["phone"], message_text)
    return {
        "nudge_id": nudge_id,
        "household_id": household_id,
        "sent_at": now,
        "links": links,
    }
