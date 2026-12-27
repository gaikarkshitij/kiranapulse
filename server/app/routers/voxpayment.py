from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, Header, HTTPException

from ..models import (
    VoxPaymentCallbackRequest,
    VoxPaymentConfigUpdateRequest,
    VoxPaymentInitRequest,
    VoxPaymentRefundRequest,
    VoxPaymentSimulateRequest,
    VoxPaymentTagStaticQrRequest,
)
from ..services import voxpayment
from .deps import get_current_user, get_db, require_owner

router = APIRouter(prefix="/api/v1", tags=["voxpayment-offline-partner"])


@router.get("/voxpayment/config")
def get_voxpayment_config(conn: sqlite3.Connection = Depends(get_db)):
    return {"config": voxpayment.get_public_voxpayment_config(conn)}


@router.patch("/voxpayment/config")
def update_voxpayment_config(
    req: VoxPaymentConfigUpdateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    return {"config": voxpayment.update_voxpayment_config(conn, req, by_user_id=user["id"])}


@router.post("/voxpayment/init")
def init_voxpayment_payment(
    req: VoxPaymentInitRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    try:
        return voxpayment.init_voxpayment_payment(conn, req, by_user_id=user["id"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/voxpayment/status/{transaction_id}")
def get_voxpayment_status(transaction_id: str, conn: sqlite3.Connection = Depends(get_db)):
    try:
        return voxpayment.check_voxpayment_status(conn, transaction_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/voxpayment/cancel/{transaction_id}")
def cancel_voxpayment_payment(transaction_id: str, conn: sqlite3.Connection = Depends(get_db)):
    try:
        return voxpayment.cancel_voxpayment_transaction(conn, transaction_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/voxpayment/simulate/{transaction_id}")
def simulate_voxpayment_sandbox(
    transaction_id: str,
    req: VoxPaymentSimulateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    try:
        return voxpayment.simulate_sandbox_callback(conn, transaction_id, req.outcome, req.instrument)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/payments/voxpayment/callback")
def voxpayment_s2s_callback(
    req: VoxPaymentCallbackRequest,
    x_verify: str = Header(default="", alias="X-VERIFY"),
    conn: sqlite3.Connection = Depends(get_db),
):
    """Official VoxPayment Offline S2S Callback endpoint (Base64 response + SHA-256 X-VERIFY header)."""
    try:
        txn = voxpayment.process_s2s_callback(conn, req.response, x_verify)
        return {"success": True, "transaction_id": txn["transaction_id"], "status": txn["status"]}
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/voxpayment/refund")
def refund_voxpayment_payment(
    req: VoxPaymentRefundRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    try:
        return voxpayment.refund_voxpayment_transaction(
            conn,
            transaction_id=req.transaction_id,
            amount_paise=req.amount_paise,
            reason=req.reason,
            by_user_id=user["id"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/voxpayment/static-qr/tag")
def tag_static_qr(
    req: VoxPaymentTagStaticQrRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    try:
        return voxpayment.tag_static_qr_to_bill(conn, req.transaction_id, req.bill_id, by_user_id=user["id"])
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/voxpayment/transactions")
def list_voxpayment_txns(limit: int = 50, conn: sqlite3.Connection = Depends(get_db)):
    return {"transactions": voxpayment.list_voxpayment_transactions(conn, limit=limit)}
