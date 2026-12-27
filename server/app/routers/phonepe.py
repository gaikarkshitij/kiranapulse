from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, Header, HTTPException

from ..models import (
    PhonePeCallbackRequest,
    PhonePeConfigUpdateRequest,
    PhonePeInitRequest,
    PhonePeRefundRequest,
    PhonePeSimulateRequest,
    PhonePeTagStaticQrRequest,
)
from ..services import phonepe_offline
from .deps import get_current_user, get_db, require_owner

router = APIRouter(prefix="/api/v1", tags=["phonepe-offline-partner"])


@router.get("/phonepe/config")
def get_phonepe_config(conn: sqlite3.Connection = Depends(get_db)):
    return {"config": phonepe_offline.get_public_phonepe_config(conn)}


@router.patch("/phonepe/config")
def update_phonepe_config(
    req: PhonePeConfigUpdateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    return {"config": phonepe_offline.update_phonepe_config(conn, req, by_user_id=user["id"])}


@router.post("/phonepe/init")
def init_phonepe_payment(
    req: PhonePeInitRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    try:
        return phonepe_offline.init_phonepe_payment(conn, req, by_user_id=user["id"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/phonepe/status/{transaction_id}")
def get_phonepe_status(transaction_id: str, conn: sqlite3.Connection = Depends(get_db)):
    try:
        return phonepe_offline.check_phonepe_status(conn, transaction_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/phonepe/cancel/{transaction_id}")
def cancel_phonepe_payment(transaction_id: str, conn: sqlite3.Connection = Depends(get_db)):
    try:
        return phonepe_offline.cancel_phonepe_transaction(conn, transaction_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/phonepe/simulate/{transaction_id}")
def simulate_phonepe_sandbox(
    transaction_id: str,
    req: PhonePeSimulateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    try:
        return phonepe_offline.simulate_sandbox_callback(conn, transaction_id, req.outcome, req.instrument)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/payments/phonepe/callback")
def phonepe_s2s_callback(
    req: PhonePeCallbackRequest,
    x_verify: str = Header(default="", alias="X-VERIFY"),
    conn: sqlite3.Connection = Depends(get_db),
):
    """Official PhonePe Offline S2S Callback endpoint (Base64 response + SHA-256 X-VERIFY header)."""
    try:
        txn = phonepe_offline.process_s2s_callback(conn, req.response, x_verify)
        return {"success": True, "transaction_id": txn["transaction_id"], "status": txn["status"]}
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/phonepe/refund")
def refund_phonepe_payment(
    req: PhonePeRefundRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    try:
        return phonepe_offline.refund_phonepe_transaction(
            conn,
            transaction_id=req.transaction_id,
            amount_paise=req.amount_paise,
            reason=req.reason,
            by_user_id=user["id"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/phonepe/static-qr/tag")
def tag_static_qr(
    req: PhonePeTagStaticQrRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    try:
        return phonepe_offline.tag_static_qr_to_bill(conn, req.transaction_id, req.bill_id, by_user_id=user["id"])
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/phonepe/transactions")
def list_phonepe_txns(limit: int = 50, conn: sqlite3.Connection = Depends(get_db)):
    return {"transactions": phonepe_offline.list_phonepe_transactions(conn, limit=limit)}
