from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response

from ..models import CreateBillRequest, CreateReturnRequest, ParkBillRequest
from ..services import billing, gst_export, receipt
from .deps import get_current_user, get_db, require_owner

router = APIRouter(prefix="/api/v1", tags=["billing-pos"])


@router.post("/bills")
def create_bill_endpoint(req: CreateBillRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(get_current_user)):
    try:
        return billing.create_bill(conn, req, by_user_id=user["id"])
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/bills")
def list_bills(
    q: str = "",
    mode: str = "all",
    date_from: str = "",
    date_to: str = "",
    limit: int = 100,
    conn: sqlite3.Connection = Depends(get_db),
):
    sql = """
        SELECT b.*,
               h.name AS household_name,
               u.name AS cashier_name,
               (SELECT phone FROM household_phones hp WHERE hp.household_id = b.household_id AND hp.is_primary = 1 LIMIT 1) AS buyer_phone,
               (SELECT COUNT(*) FROM bill_lines bl WHERE bl.bill_id = b.id) AS line_count,
               (SELECT COUNT(*) FROM returns r WHERE r.original_bill_id = b.id) AS return_count,
               COALESCE((SELECT SUM(r.total_paise) FROM returns r WHERE r.original_bill_id = b.id), 0) AS returned_total_paise
        FROM bills b
        LEFT JOIN households h ON h.id = b.household_id
        LEFT JOIN users u ON u.id = b.by_user_id
        WHERE 1=1
    """
    params: list = []
    if q.strip():
        like = f"%{q.strip()}%"
        sql += """
            AND (
                b.bill_no LIKE ?
                OR COALESCE(b.buyer_name_snapshot, '') LIKE ?
                OR COALESCE(h.name, '') LIKE ?
                OR EXISTS (
                    SELECT 1 FROM household_phones hp
                    WHERE hp.household_id = b.household_id AND hp.phone LIKE ?
                )
            )
        """
        params.extend([like, like, like, like])

    if mode == "cash":
        sql += " AND b.cash_paise > 0 AND b.upi_paise = 0 AND b.udhaar_paise = 0"
    elif mode == "upi":
        sql += " AND b.upi_paise > 0 AND b.cash_paise = 0 AND b.udhaar_paise = 0"
    elif mode == "udhaar":
        sql += " AND b.udhaar_paise > 0"
    elif mode == "split":
        sql += " AND ((b.cash_paise > 0) + (b.upi_paise > 0) + (b.udhaar_paise > 0)) >= 2"
    elif mode == "returned":
        sql += " AND b.status IN ('partial_return', 'returned')"

    if date_from.strip():
        sql += " AND substr(b.created_at, 1, 10) >= ?"
        params.append(date_from.strip()[:10])
    if date_to.strip():
        sql += " AND substr(b.created_at, 1, 10) <= ?"
        params.append(date_to.strip()[:10])

    sql += " ORDER BY b.created_at DESC, b.id DESC LIMIT ?"
    params.append(limit)
    rows = [dict(r) for r in conn.execute(sql, params).fetchall()]

    totals = conn.execute(
        """
        SELECT COUNT(*) AS total_bills,
               COALESCE(SUM(total_paise), 0) AS gross_sales_paise,
               COALESCE(SUM(cash_paise), 0) AS cash_paise,
               COALESCE(SUM(upi_paise), 0) AS upi_paise,
               COALESCE(SUM(udhaar_paise), 0) AS udhaar_paise,
               COALESCE((SELECT SUM(total_paise) FROM returns), 0) AS returned_paise,
               COALESCE((SELECT COUNT(*) FROM returns), 0) AS return_count
        FROM bills
        """
    ).fetchone()

    return {
        "bills": rows,
        "summary": dict(totals) if totals else {},
    }


@router.get("/bills/{bill_id}")
def get_bill_endpoint(bill_id: int, conn: sqlite3.Connection = Depends(get_db)):
    try:
        return billing.get_bill_detail(conn, bill_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/bills/{bill_id}/upi-qr.svg")
def get_bill_upi_qr(bill_id: int, amount_paise: int | None = None, conn: sqlite3.Connection = Depends(get_db)):
    try:
        bill = billing.get_bill_detail(conn, bill_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    vpa = bill["store"].get("upi_vpa") or "sharmakirana@okaxis"
    amt = amount_paise or (bill["upi_paise"] if bill["upi_paise"] > 0 else bill["total_paise"])
    uri = billing.build_upi_uri(vpa, bill["store"]["name"], amt, bill["bill_no"])
    svg = billing.build_upi_qr_svg(uri)
    return Response(content=svg, media_type="image/svg+xml")


@router.get("/upi-preview-qr.svg")
def preview_upi_qr(amount_paise: int, note: str = "KiranaPulse", conn: sqlite3.Connection = Depends(get_db)):
    store = conn.execute("SELECT name, upi_vpa FROM store WHERE id = 1").fetchone()
    uri = billing.build_upi_uri(store["upi_vpa"] or "sharmakirana@okaxis", store["name"], max(100, amount_paise), note)
    svg = billing.build_upi_qr_svg(uri)
    return Response(content=svg, media_type="image/svg+xml")


@router.get("/bills/{bill_id}/escpos.bin")
def get_bill_escpos_raster(bill_id: int, width_mm: int = 58, conn: sqlite3.Connection = Depends(get_db)):
    try:
        bill = billing.get_bill_detail(conn, bill_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    raw = receipt.render_receipt_raster_escpos(bill, width_mm=58 if width_mm <= 58 else 80)
    return Response(
        content=raw,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{bill["bill_no"]}-escpos.bin"'},
    )


@router.get("/parked-bills")
def list_parked_bills(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute("SELECT * FROM parked_bills ORDER BY id DESC").fetchall()
    out = []
    for r in rows:
        item = dict(r)
        item["payload"] = json.loads(item["payload_json"])
        out.append(item)
    return {"parked_bills": out}


@router.post("/parked-bills")
def park_bill(req: ParkBillRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(get_current_user)):
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    cur = conn.execute(
        "INSERT INTO parked_bills (label, household_id, payload_json, created_at, by_user_id) VALUES (?, ?, ?, ?, ?)",
        (req.label, req.household_id, json.dumps(req.payload), now, user["id"]),
    )
    return {"id": cur.lastrowid, "label": req.label}


@router.delete("/parked-bills/{parked_id}")
def delete_parked_bill(parked_id: int, conn: sqlite3.Connection = Depends(get_db)):
    conn.execute("DELETE FROM parked_bills WHERE id = ?", (parked_id,))
    return {"deleted": True}


@router.get("/returns")
def list_returns(limit: int = 100, conn: sqlite3.Connection = Depends(get_db)):
    rows = [
        dict(r)
        for r in conn.execute(
            """
            SELECT r.*, b.bill_no AS original_bill_no,
                   COALESCE(h.name, b.buyer_name_snapshot, 'Walk-in Cash') AS customer_name,
                   u.name AS cashier_name
            FROM returns r
            JOIN bills b ON b.id = r.original_bill_id
            LEFT JOIN households h ON h.id = r.household_id
            LEFT JOIN users u ON u.id = r.by_user_id
            ORDER BY r.created_at DESC, r.id DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    ]
    for ret in rows:
        ret["lines"] = [
            dict(rl)
            for rl in conn.execute(
                """
                SELECT rl.*, bl.product_name_snapshot, p.sell_unit, sg.base_unit
                FROM return_lines rl
                JOIN bill_lines bl ON bl.id = rl.bill_line_id
                JOIN products p ON p.id = rl.product_id
                LEFT JOIN staple_groups sg ON sg.id = p.staple_group_id
                WHERE rl.return_id = ?
                """,
                (ret["id"],),
            ).fetchall()
        ]
    return {"returns": rows}


@router.post("/returns")
def create_return_endpoint(req: CreateReturnRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    try:
        return billing.create_return(conn, req, by_user_id=user["id"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/daily-close")
def daily_close_endpoint(date: str | None = None, conn: sqlite3.Connection = Depends(get_db)):
    return gst_export.get_daily_close(conn, date)
