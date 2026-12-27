from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException

from ..models import CreatePurchaseRequest, ProductCreateRequest, StockAdjustRequest
from ..services import search
from .deps import get_current_user, get_db, require_owner

router = APIRouter(prefix="/api/v1", tags=["catalog-inventory"])


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@router.get("/staple-groups")
def list_staple_groups(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute("SELECT * FROM staple_groups ORDER BY canonical_name ASC").fetchall()
    return {"staple_groups": [dict(r) for r in rows]}


@router.get("/tax-rates")
def list_tax_rates(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute(
        """
        SELECT hsn, rate_bp, cess_bp, effective_from, description
        FROM tax_rates
        WHERE effective_to IS NULL
        ORDER BY rate_bp ASC, hsn ASC
        """
    ).fetchall()
    return {"tax_rates": [dict(r) for r in rows]}


@router.get("/products")
def list_products(
    q: str = "",
    limit: int = 100,
    staple_only: bool = False,
    low_stock_only: bool = False,
    is_loose: bool | None = None,
    conn: sqlite3.Connection = Depends(get_db),
):
    items = search.search_products(
        conn,
        query=q,
        limit=limit,
        staple_only=staple_only,
        low_stock_only=low_stock_only,
        is_loose=is_loose,
    )
    return {"products": items, "count": len(items)}


@router.post("/products")
def create_product(req: ProductCreateRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    if req.mrp_paise > 0 and req.sell_price_paise > req.mrp_paise:
        raise HTTPException(
            status_code=400,
            detail="Selling price cannot exceed MRP. All items must be sold at MRP or a discount only.",
        )
    now = _now()
    cur = conn.execute(
        """
        INSERT INTO products (
            name, hindi_name, aliases, barcode, staple_group_id, base_qty_bu,
            sell_unit, purchase_unit, purchase_factor_bu, is_loose, hsn, reorder_level_bu, active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        """,
        (
            req.name, req.hindi_name, req.aliases, req.barcode or None, req.staple_group_id,
            req.base_qty_bu, req.sell_unit, req.purchase_unit, req.purchase_factor_bu,
            1 if req.is_loose else 0, req.hsn, req.reorder_level_bu, now,
        ),
    )
    pid = cur.lastrowid
    bcur = conn.execute(
        "INSERT INTO batches (product_id, mrp_paise, sell_price_paise, cost_price_paise, expiry_date, active) VALUES (?, ?, ?, ?, ?, 1)",
        (pid, req.mrp_paise, req.sell_price_paise, req.cost_price_paise, req.expiry_date),
    )
    bid = bcur.lastrowid
    if req.opening_stock_bu > 0:
        conn.execute(
            "INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, at, by_user_id) VALUES (?, ?, ?, 'opening', 'New SKU opening stock', ?, ?)",
            (pid, bid, req.opening_stock_bu, now, user["id"]),
        )
    return {"product_id": pid, "batch_id": bid}


@router.post("/stock/adjust")
def adjust_stock(req: StockAdjustRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    prod = conn.execute("SELECT id, name FROM products WHERE id = ?", (req.product_id,)).fetchone()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found.")
    now = _now()
    conn.execute(
        "INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, at, by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (req.product_id, req.batch_id, req.qty_bu_delta, req.reason, req.note, now, user["id"]),
    )
    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('stock', ?, ?, ?, ?, ?)",
        (str(req.product_id), req.reason, json.dumps({"qty_bu_delta": req.qty_bu_delta, "note": req.note}), now, user["id"]),
    )
    new_stock = conn.execute("SELECT stock_bu FROM v_product_stock WHERE product_id = ?", (req.product_id,)).fetchone()["stock_bu"]
    return {"product_id": req.product_id, "stock_bu": int(new_stock)}


@router.get("/suppliers")
def list_suppliers(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute("SELECT * FROM suppliers ORDER BY name ASC").fetchall()
    return {"suppliers": [dict(r) for r in rows]}


@router.get("/purchases")
def list_purchases(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute(
        """
        SELECT p.*, s.name AS supplier_name
        FROM purchases p
        JOIN suppliers s ON s.id = p.supplier_id
        ORDER BY p.created_at DESC
        LIMIT 30
        """
    ).fetchall()
    return {"purchases": [dict(r) for r in rows]}


@router.post("/purchases")
def create_purchase(req: CreatePurchaseRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    now = _now()
    total_paise = 0
    tax_paise = 0
    line_rows = []
    for ln in req.lines:
        prod = conn.execute("SELECT base_qty_bu FROM products WHERE id = ?", (ln.product_id,)).fetchone()
        if not prod:
            raise HTTPException(status_code=404, detail=f"Product {ln.product_id} not found.")
        line_tot = round((ln.qty_bu / prod["base_qty_bu"]) * ln.unit_cost_paise)
        line_tax = round(line_tot * ln.tax_rate_bp / (10000 + ln.tax_rate_bp)) if ln.tax_rate_bp > 0 else 0
        total_paise += line_tot
        tax_paise += line_tax
        bid = ln.batch_id
        if bid is None:
            brow = conn.execute("SELECT id FROM batches WHERE product_id = ? AND active = 1 LIMIT 1", (ln.product_id,)).fetchone()
            bid = brow["id"] if brow else None
        line_rows.append((ln.product_id, bid, ln.qty_bu, ln.unit_cost_paise, ln.tax_rate_bp, line_tot))

    pcur = conn.execute(
        "INSERT INTO purchases (supplier_id, invoice_no, invoice_date, total_paise, tax_paise, created_at, by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (req.supplier_id, req.invoice_no, req.invoice_date, total_paise, tax_paise, now, user["id"]),
    )
    pid = pcur.lastrowid
    for prod_id, bid, qbu, ucost, rbp, ltot in line_rows:
        conn.execute(
            "INSERT INTO purchase_lines (purchase_id, product_id, batch_id, qty_bu, unit_cost_paise, tax_rate_bp, line_total_paise) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (pid, prod_id, bid, qbu, ucost, rbp, ltot),
        )
        conn.execute(
            "INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, ref_type, ref_id, at, by_user_id) VALUES (?, ?, ?, 'purchase', ?, 'purchase', ?, ?, ?)",
            (prod_id, bid, qbu, f"Purchase {req.invoice_no}", pid, now, user["id"]),
        )
    return {"purchase_id": pid, "total_paise": total_paise}
