from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from ..models import (
    CreateOrderFromNudgeRequest,
    DueEventActionRequest,
    PredictionOverrideRequest,
    SendNudgeRequest,
    UpdateOrderStatusRequest,
)
from ..services import messaging, replenishment
from .deps import get_current_user, get_db

router = APIRouter(prefix="/api/v1", tags=["replenishment-queue"])


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@router.post("/replenishment/recompute")
def recompute_predictions(conn: sqlite3.Connection = Depends(get_db)):
    return replenishment.compute_all_predictions(conn)


@router.get("/replenishment/queue")
def get_queue(conn: sqlite3.Connection = Depends(get_db)):
    return messaging.get_morning_queue(conn)


@router.get("/replenishment/leakage")
def get_leakage(conn: sqlite3.Connection = Depends(get_db)):
    return {"leakage_households": replenishment.get_leakage_winback(conn)}


@router.get("/replenishment/lift")
def get_lift(conn: sqlite3.Connection = Depends(get_db)):
    return replenishment.get_lift_metrics(conn)


@router.post("/replenishment/send-nudge")
def send_nudge(req: SendNudgeRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(get_current_user)):
    try:
        return messaging.record_sent_nudge(
            conn=conn,
            household_id=req.household_id,
            message_text=req.message_text,
            kind=req.kind,
            due_event_id=req.due_event_id,
            template_id=req.template_id,
            ai_crafted=req.ai_crafted,
            by_user_id=user["id"],
        )
    except PermissionError as exc:
        raise HTTPException(status_code=429, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/replenishment/due-events/{due_event_id}/action")
def due_event_action(due_event_id: int, req: DueEventActionRequest, conn: sqlite3.Connection = Depends(get_db)):
    ev = conn.execute("SELECT * FROM due_events WHERE id = ?", (due_event_id,)).fetchone()
    if not ev:
        raise HTTPException(status_code=404, detail="Due event not found.")
    if req.action == "skip":
        conn.execute("UPDATE due_events SET status = 'skipped' WHERE id = ?", (due_event_id,))
        return {"id": due_event_id, "status": "skipped"}
    conn.execute("UPDATE due_events SET status = 'snoozed', predicted_date = date(predicted_date, ?) WHERE id = ?", (f"+{req.snooze_days} days", due_event_id))
    return {"id": due_event_id, "status": "snoozed"}


@router.post("/replenishment/override")
def override_prediction(req: PredictionOverrideRequest, conn: sqlite3.Connection = Depends(get_db)):
    now = _now()
    conn.execute(
        """
        INSERT INTO household_prediction_overrides (household_id, staple_group_id, paused, manual_cycle_days, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(household_id, staple_group_id) DO UPDATE SET
            paused = excluded.paused,
            manual_cycle_days = excluded.manual_cycle_days,
            updated_at = excluded.updated_at
        """,
        (req.household_id, req.staple_group_id, 1 if req.paused else 0, req.manual_cycle_days, now),
    )
    replenishment.compute_all_predictions(conn)
    return {"updated": True}


@router.get("/orders")
def list_orders(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute(
        """
        SELECT o.*, h.name AS household_name,
               (SELECT phone FROM household_phones hp WHERE hp.household_id = h.id AND hp.is_primary = 1 LIMIT 1) AS primary_phone
        FROM orders o
        JOIN households h ON h.id = o.household_id
        ORDER BY CASE o.status WHEN 'new' THEN 1 WHEN 'packed' THEN 2 WHEN 'delivered' THEN 3 WHEN 'billed' THEN 4 ELSE 5 END, o.id DESC
        """
    ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        item["items"] = json.loads(item["items_json"])
        out.append(item)
    return {"orders": out}


@router.post("/orders/from-nudge")
def create_order_from_nudge(req: CreateOrderFromNudgeRequest, conn: sqlite3.Connection = Depends(get_db)):
    now = _now()
    # Resolve staple group items into concrete catalog products if product_id missing
    resolved_items = []
    for it in req.items:
        if it.get("product_id"):
            resolved_items.append(it)
            continue
        sg_id = it.get("staple_group_id")
        prod = None
        if sg_id:
            prod = conn.execute("SELECT id, name, base_qty_bu FROM products WHERE staple_group_id = ? AND active = 1 ORDER BY is_loose DESC, id ASC LIMIT 1", (sg_id,)).fetchone()
        if prod:
            resolved_items.append(
                {
                    "product_id": prod["id"],
                    "product_name": prod["name"],
                    "qty_bu": int(it.get("suggested_qty_bu", prod["base_qty_bu"])),
                }
            )
    cur = conn.execute(
        """
        INSERT INTO orders (nudge_id, household_id, items_json, delivery_slot, note, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'new', ?, ?)
        """,
        (req.nudge_id, req.household_id, json.dumps(resolved_items), req.delivery_slot, req.note, now, now),
    )
    return {"order_id": cur.lastrowid, "items": resolved_items}


@router.patch("/orders/{order_id}")
def update_order_status(order_id: int, req: UpdateOrderStatusRequest, conn: sqlite3.Connection = Depends(get_db)):
    now = _now()
    conn.execute(
        "UPDATE orders SET status = ?, bill_id = COALESCE(?, bill_id), updated_at = ? WHERE id = ?",
        (req.status, req.bill_id, now, order_id),
    )
    return {"id": order_id, "status": req.status}
