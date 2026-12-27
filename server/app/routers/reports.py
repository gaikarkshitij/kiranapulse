from __future__ import annotations

import json
import sqlite3

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response

from ..models import TallyConfigUpdateRequest, UpiManualMatchRequest
from ..services import gst_export, tally_export, upi_reconcile
from .deps import get_db, require_owner

router = APIRouter(prefix="/api/v1/reports", tags=["reports-gst"])


@router.get("/overview")
def reports_overview(period: str | None = None, days: int = 30, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    return {
        "daily_close": gst_export.get_daily_close(conn),
        "udhaar_aging": gst_export.get_udhaar_aging(conn),
        "pnl_and_valuation": gst_export.get_simple_pnl_and_valuation(conn, days=days),
        "gst": gst_export.generate_gst_returns(conn, period),
    }


@router.get("/gstr1.json")
def download_gstr1_json(period: str | None = None, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    gst = gst_export.generate_gst_returns(conn, period)
    return JSONResponse(
        content=gst["gstr1"],
        headers={"Content-Disposition": f'attachment; filename="GSTR1-{gst["period"]}.json"'},
    )


@router.get("/tally/config")
def get_tally_config_endpoint(conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    return tally_export.get_tally_config_with_parties(conn)


@router.patch("/tally/config")
def update_tally_config_endpoint(
    req: TallyConfigUpdateRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    return tally_export.update_tally_config(conn, req, by_user_id=user["id"])


@router.get("/tally/preview")
def preview_tally_export(
    period: str | None = None,
    mode: str | None = None,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    return tally_export.build_tally_export_dataset(conn, period_yyyy_mm=period, mode_override=mode)


@router.get("/tally.xml")
def download_tally_xml(
    period: str | None = None,
    mode: str | None = None,
    include_masters: bool = True,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    xml_str = tally_export.generate_tally_xml(
        conn,
        period_yyyy_mm=period,
        mode_override=mode,
        include_masters=include_masters,
    )
    suffix = period or "current"
    return Response(
        content=xml_str,
        media_type="application/xml",
        headers={"Content-Disposition": f'attachment; filename="KiranaPulse-Tally-{suffix}.xml"'},
    )


@router.get("/tally.json")
def download_tally_json(
    period: str | None = None,
    mode: str | None = None,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    payload = tally_export.generate_tally_json(conn, period_yyyy_mm=period, mode_override=mode)
    return JSONResponse(
        content=payload,
        headers={"Content-Disposition": f'attachment; filename="KiranaPulse-TallyPrime7-{payload["period"]}.json"'},
    )


@router.get("/upi-reconciliation")
def get_upi_reconciliation(
    date: str | None = None,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    return upi_reconcile.get_upi_reconciliation_report(conn, date)


@router.post("/upi-reconciliation/import")
async def import_upi_reconciliation_statement(
    file: UploadFile = File(...),
    date: str = Form(""),
    dry_run: bool = Form(True),
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    from datetime import datetime, timezone

    target_date = date.strip()[:10] or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    content = await file.read()
    try:
        return upi_reconcile.reconcile_upi_statement(
            conn,
            target_date=target_date,
            filename=file.filename or "upi-statement.csv",
            content=content,
            by_user_id=user["id"],
            dry_run=dry_run,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/upi-reconciliation/manual-match")
def manual_match_upi(
    req: UpiManualMatchRequest,
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    try:
        return upi_reconcile.manual_match_upi_payment(
            conn,
            payment_id=req.payment_id,
            utr=req.utr,
            reconciled=req.reconciled,
            note=req.note,
            by_user_id=user["id"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/audit-log")
def get_audit_log(limit: int = 50, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    rows = conn.execute(
        """
        SELECT a.*, u.name AS user_name
        FROM audit_log a
        LEFT JOIN users u ON u.id = a.by_user_id
        ORDER BY a.id DESC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()
    return {"entries": [dict(r) for r in rows]}
