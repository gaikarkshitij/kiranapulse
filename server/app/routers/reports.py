from __future__ import annotations

import json
import sqlite3

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, Response

from ..services import gst_export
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


@router.get("/tally.xml")
def download_tally_xml(period: str | None = None, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    xml_str = gst_export.generate_tally_xml(conn, period)
    return Response(
        content=xml_str,
        media_type="application/xml",
        headers={"Content-Disposition": 'attachment; filename="KiranaPulse-Tally-Vouchers.xml"'},
    )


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
