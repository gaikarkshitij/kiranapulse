from __future__ import annotations

import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from ..services import importer, upi_reconcile
from .deps import get_db, require_owner

router = APIRouter(prefix="/api/v1/import", tags=["bulk-import"])


@router.get("/templates/products.csv")
def download_products_template():
    return Response(
        content=importer.PRODUCTS_TEMPLATE_CSV.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="kiranapulse-products-template.csv"'},
    )


@router.get("/templates/udhaar.csv")
def download_udhaar_template():
    return Response(
        content=importer.UDHAAR_TEMPLATE_CSV.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="kiranapulse-udhaar-template.csv"'},
    )


@router.get("/templates/upi-statement.csv")
def download_upi_statement_template(date: str | None = None, conn: sqlite3.Connection = Depends(get_db)):
    """
    Generate a sample day-end UPI / bank statement CSV.
    If the store has UPI bills on `date`, seeds realistic rows matching them plus one unmatched QR credit
    so shop owners can test day-end matching right away.
    """
    d = (date or datetime.now(timezone.utc).strftime("%Y-%m-%d"))[:10]
    report = upi_reconcile.get_upi_reconciliation_report(conn, d)
    payments = report["payments"]
    if not payments:
        return Response(
            content=importer.UPI_STATEMENT_TEMPLATE_CSV.encode("utf-8"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="upi-statement-sample-{d}.csv"'},
        )

    lines = ["\ufeffdate_time,utr,reference,payer,amount,status"]
    for idx, p in enumerate(payments, start=1):
        dt_str = str(p["at"])[:16].replace("T", " ")
        utr = p["utr"] or f"63612098{idx:04d}"
        ref = p["upi_ref"] or p["source_label"]
        payer = (p["customer_name"] or "Customer").replace(",", " ")
        amt = f"{int(p['amount_paise']) / 100:.2f}"
        lines.append(f"{dt_str},{utr},{ref},{payer},{amt},SUCCESS")
    # Include one extra bank credit with no matching bill to demonstrate unmatched detection
    lines.append(f"{d} 18:45,636120999999,QR-EXTRA-WALKIN,Walk-in QR Customer,75.00,SUCCESS")
    csv_body = "\n".join(lines) + "\n"
    return Response(
        content=csv_body.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="upi-statement-sample-{d}.csv"'},
    )


@router.post("/products")
async def import_products_endpoint(
    file: UploadFile = File(...),
    dry_run: bool = Form(True),
    on_duplicate: str = Form("skip"),
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    content = await file.read()
    try:
        return importer.import_products(
            conn,
            filename=file.filename or "products.csv",
            content=content,
            by_user_id=user["id"],
            dry_run=dry_run,
            on_duplicate=on_duplicate if on_duplicate in ("skip", "update") else "skip",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/udhaar")
async def import_udhaar_endpoint(
    file: UploadFile = File(...),
    dry_run: bool = Form(True),
    on_duplicate: str = Form("skip"),
    conn: sqlite3.Connection = Depends(get_db),
    user: dict = Depends(require_owner),
):
    content = await file.read()
    try:
        return importer.import_udhaar_households(
            conn,
            filename=file.filename or "udhaar.csv",
            content=content,
            by_user_id=user["id"],
            dry_run=dry_run,
            on_duplicate=on_duplicate if on_duplicate in ("skip", "update") else "skip",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
