from __future__ import annotations

import sqlite3
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from typing import Any


def get_daily_close(conn: sqlite3.Connection, target_date: str | None = None) -> dict[str, Any]:
    d = target_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    bills = conn.execute(
        """
        SELECT COUNT(*) AS bill_count,
               COALESCE(SUM(total_paise), 0) AS gross_sales_paise,
               COALESCE(SUM(tax_paise), 0) AS tax_paise,
               COALESCE(SUM(cash_paise), 0) AS bill_cash_paise,
               COALESCE(SUM(upi_paise), 0) AS bill_upi_paise,
               COALESCE(SUM(udhaar_paise), 0) AS bill_udhaar_paise
        FROM bills
        WHERE substr(created_at, 1, 10) = ? AND status != 'returned'
        """,
        (d,),
    ).fetchone()

    settle = conn.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN mode = 'udhaar_settle' AND reference NOT LIKE 'UPI%' THEN amount_paise ELSE 0 END), 0) AS settle_cash_paise,
            COALESCE(SUM(CASE WHEN mode = 'udhaar_settle' AND reference LIKE 'UPI%' THEN amount_paise ELSE 0 END), 0) AS settle_upi_paise,
            COALESCE(SUM(CASE WHEN mode = 'udhaar_settle' THEN amount_paise ELSE 0 END), 0) AS settle_total_paise,
            COALESCE(SUM(CASE WHEN mode = 'refund_cash' THEN amount_paise ELSE 0 END), 0) AS refund_cash_paise,
            COALESCE(SUM(CASE WHEN mode = 'refund_upi' THEN amount_paise ELSE 0 END), 0) AS refund_upi_paise
        FROM payments
        WHERE substr(at, 1, 10) = ?
        """,
        (d,),
    ).fetchone()

    expected_cash = int(bills["bill_cash_paise"]) + int(settle["settle_cash_paise"]) - int(settle["refund_cash_paise"])
    expected_upi = int(bills["bill_upi_paise"]) + int(settle["settle_upi_paise"]) - int(settle["refund_upi_paise"])

    return {
        "date": d,
        "bill_count": int(bills["bill_count"]),
        "gross_sales_paise": int(bills["gross_sales_paise"]),
        "tax_paise": int(bills["tax_paise"]),
        "cash_from_bills_paise": int(bills["bill_cash_paise"]),
        "upi_from_bills_paise": int(bills["bill_upi_paise"]),
        "udhaar_issued_paise": int(bills["bill_udhaar_paise"]),
        "udhaar_collected_paise": int(settle["settle_total_paise"]),
        "refunds_paise": int(settle["refund_cash_paise"]) + int(settle["refund_upi_paise"]),
        "expected_cash_drawer_paise": expected_cash,
        "expected_upi_bank_paise": expected_upi,
    }


def get_udhaar_aging(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute(
        """
        SELECT h.id AS household_id, h.name, h.status,
               hp.phone AS primary_phone,
               vu.balance_paise,
               MAX(CASE WHEN ul.debit_paise > 0 THEN ul.at ELSE NULL END) AS last_debit_at,
               MIN(CASE WHEN ul.debit_paise > 0 THEN ul.at ELSE NULL END) AS first_debit_at
        FROM v_household_udhaar vu
        JOIN households h ON h.id = vu.household_id
        LEFT JOIN household_phones hp ON hp.household_id = h.id AND hp.is_primary = 1
        LEFT JOIN udhaar_ledger ul ON ul.household_id = h.id
        WHERE vu.balance_paise > 0
        GROUP BY h.id
        ORDER BY vu.balance_paise DESC
        """
    ).fetchall()

    now = datetime.now(timezone.utc)
    buckets = {"0_15": 0, "16_30": 0, "30_plus": 0}
    items = []
    for r in rows:
        bal = int(r["balance_paise"])
        ref_str = r["last_debit_at"] or now.strftime("%Y-%m-%dT%H:%M:%SZ")
        ref_dt = datetime.fromisoformat(ref_str.replace("Z", "+00:00"))
        age_days = max(0, (now - ref_dt).days)
        if age_days <= 15:
            bucket = "0-15 days"
            buckets["0_15"] += bal
        elif age_days <= 30:
            bucket = "16-30 days"
            buckets["16_30"] += bal
        else:
            bucket = "30+ days"
            buckets["30_plus"] += bal

        items.append(
            {
                "household_id": r["household_id"],
                "name": r["name"],
                "primary_phone": r["primary_phone"],
                "balance_paise": bal,
                "age_days": age_days,
                "bucket": bucket,
                "last_debit_at": r["last_debit_at"],
            }
        )

    return {
        "total_receivable_paise": sum(buckets.values()),
        "buckets_paise": buckets,
        "households": items,
    }


def get_simple_pnl_and_valuation(conn: sqlite3.Connection, days: int = 30) -> dict[str, Any]:
    sales = conn.execute(
        """
        SELECT COALESCE(SUM(subtotal_paise), 0) AS net_sales_paise,
               COALESCE(SUM(tax_paise), 0) AS output_tax_paise,
               COALESCE(SUM(total_paise), 0) AS gross_sales_paise,
               COUNT(*) AS bill_count
        FROM bills
        WHERE date(created_at) >= date('now', ?) AND status != 'returned'
        """,
        (f"-{days} days",),
    ).fetchone()

    cogs_row = conn.execute(
        """
        SELECT COALESCE(SUM(
            ROUND((bl.qty_bu * 1.0 / p.base_qty_bu) *
                  CASE WHEN COALESCE(ba.cost_price_paise, 0) > 0 THEN ba.cost_price_paise ELSE ROUND(bl.unit_price_paise * 0.85) END)
        ), 0) AS est_cogs_paise
        FROM bill_lines bl
        JOIN bills b ON b.id = bl.bill_id
        JOIN products p ON p.id = bl.product_id
        LEFT JOIN batches ba ON ba.id = bl.batch_id
        WHERE date(b.created_at) >= date('now', ?) AND b.status != 'returned'
        """,
        (f"-{days} days",),
    ).fetchone()

    purchases = conn.execute(
        """
        SELECT COALESCE(SUM(total_paise), 0) AS purchases_paise,
               COALESCE(SUM(tax_paise), 0) AS input_tax_paise
        FROM purchases
        WHERE date(invoice_date) >= date('now', ?)
        """,
        (f"-{days} days",),
    ).fetchone()

    val = conn.execute(
        """
        SELECT COALESCE(SUM(
            ROUND((GREATEST_ZERO.stock * 1.0 / p.base_qty_bu) *
                  CASE WHEN COALESCE(b.cost_price_paise, 0) > 0 THEN b.cost_price_paise ELSE ROUND(b.sell_price_paise * 0.85) END)
        ), 0) AS stock_cost_paise,
        COALESCE(SUM(
            ROUND((GREATEST_ZERO.stock * 1.0 / p.base_qty_bu) * b.sell_price_paise)
        ), 0) AS stock_retail_paise
        FROM (
            SELECT product_id, CASE WHEN stock_bu > 0 THEN stock_bu ELSE 0 END AS stock FROM v_product_stock
        ) GREATEST_ZERO
        JOIN products p ON p.id = GREATEST_ZERO.product_id
        LEFT JOIN batches b ON b.id = (SELECT id FROM batches WHERE product_id = p.id AND active = 1 ORDER BY id ASC LIMIT 1)
        """
    ).fetchone()

    net_sales = int(sales["net_sales_paise"])
    est_cogs = int(cogs_row["est_cogs_paise"])
    gross_profit = net_sales - est_cogs

    return {
        "window_days": days,
        "bill_count": int(sales["bill_count"]),
        "gross_sales_paise": int(sales["gross_sales_paise"]),
        "net_sales_paise": net_sales,
        "output_tax_paise": int(sales["output_tax_paise"]),
        "estimated_cogs_paise": est_cogs,
        "estimated_gross_profit_paise": gross_profit,
        "gross_margin_pct": round(100.0 * gross_profit / net_sales, 1) if net_sales > 0 else 0.0,
        "purchases_paise": int(purchases["purchases_paise"]),
        "input_tax_paise": int(purchases["input_tax_paise"]),
        "stock_cost_valuation_paise": int(val["stock_cost_paise"]),
        "stock_retail_valuation_paise": int(val["stock_retail_paise"]),
    }


def generate_gst_returns(conn: sqlite3.Connection, period_yyyy_mm: str | None = None) -> dict[str, Any]:
    store = dict(conn.execute("SELECT * FROM store WHERE id = 1").fetchone())
    fp = period_yyyy_mm or datetime.now(timezone.utc).strftime("%Y-%m")

    bills = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM bills WHERE strftime('%Y-%m', created_at) = ? AND status != 'returned' ORDER BY created_at ASC",
            (fp,),
        ).fetchall()
    ]

    b2b_map: dict[str, list[dict[str, Any]]] = {}
    b2cs_map: dict[int, dict[str, int]] = {}
    total_taxable = 0
    total_cgst = 0
    total_sgst = 0
    total_turnover = 0

    for b in bills:
        total_turnover += int(b["total_paise"])
        total_taxable += int(b["subtotal_paise"])
        total_cgst += int(b["cgst_paise"])
        total_sgst += int(b["sgst_paise"])

        lines = conn.execute("SELECT * FROM bill_lines WHERE bill_id = ?", (b["id"],)).fetchall()
        if b["buyer_gstin_snapshot"]:
            ctin = b["buyer_gstin_snapshot"]
            itms = []
            by_rate: dict[int, dict[str, int]] = {}
            for l in lines:
                r = int(l["tax_rate_bp"])
                entry = by_rate.setdefault(r, {"txval": 0, "camt": 0, "samt": 0})
                tax = int(l["tax_paise"])
                entry["txval"] += int(l["line_total_paise"]) - tax
                entry["camt"] += tax // 2
                entry["samt"] += tax - (tax // 2)
            for idx, (rt_bp, vals) in enumerate(by_rate.items(), start=1):
                itms.append(
                    {
                        "num": idx,
                        "itm_det": {
                            "rt": round(rt_bp / 100.0, 2),
                            "txval": round(vals["txval"] / 100.0, 2),
                            "camt": round(vals["camt"] / 100.0, 2),
                            "samt": round(vals["samt"] / 100.0, 2),
                        },
                    }
                )
            b2b_map.setdefault(ctin, []).append(
                {
                    "inum": b["bill_no"],
                    "idt": b["created_at"][:10],
                    "val": round(b["total_paise"] / 100.0, 2),
                    "pos": store["state_code"],
                    "itms": itms,
                }
            )
        else:
            for l in lines:
                r = int(l["tax_rate_bp"])
                entry = b2cs_map.setdefault(r, {"txval": 0, "camt": 0, "samt": 0})
                tax = int(l["tax_paise"])
                entry["txval"] += int(l["line_total_paise"]) - tax
                entry["camt"] += tax // 2
                entry["samt"] += tax - (tax // 2)

    hsn_rows = conn.execute(
        """
        SELECT
            CASE WHEN instr(bl.hsn_snapshot, '-') > 0
                 THEN substr(bl.hsn_snapshot, 1, instr(bl.hsn_snapshot, '-') - 1)
                 ELSE bl.hsn_snapshot
            END AS hsn,
            bl.tax_rate_bp,
            SUM(bl.qty_bu) AS total_qty_bu,
            SUM(bl.line_total_paise - bl.tax_paise) AS txval_paise,
            SUM(bl.tax_paise) AS tax_paise,
            SUM(bl.line_total_paise) AS val_paise
        FROM bill_lines bl
        JOIN bills b ON b.id = bl.bill_id
        WHERE strftime('%Y-%m', b.created_at) = ? AND b.status != 'returned'
        GROUP BY hsn, bl.tax_rate_bp
        ORDER BY val_paise DESC
        """,
        (fp,),
    ).fetchall()

    hsn_data = [
        {
            "num": idx,
            "hsn_sc": r["hsn"],
            "uqc": "KGS",
            "qty": round(r["total_qty_bu"] / 1000.0, 2),
            "rt": round(r["tax_rate_bp"] / 100.0, 2),
            "val": round(r["val_paise"] / 100.0, 2),
            "txval": round(r["txval_paise"] / 100.0, 2),
            "camt": round((r["tax_paise"] // 2) / 100.0, 2),
            "samt": round((r["tax_paise"] - (r["tax_paise"] // 2)) / 100.0, 2),
        }
        for idx, r in enumerate(hsn_rows, start=1)
    ]

    gstr1 = {
        "gstin": store["gstin"] or "UNREGISTERED",
        "fp": fp[5:7] + fp[:4],
        "b2b": [{"ctin": ctin, "inv": invs} for ctin, invs in b2b_map.items()],
        "b2cs": [
            {
                "sply_ty": "INTRA",
                "pos": store["state_code"],
                "rt": round(rt_bp / 100.0, 2),
                "txval": round(vals["txval"] / 100.0, 2),
                "camt": round(vals["camt"] / 100.0, 2),
                "samt": round(vals["samt"] / 100.0, 2),
            }
            for rt_bp, vals in sorted(b2cs_map.items())
        ],
        "hsn": {"data": hsn_data},
    }

    # Composition CMP-08 (1% flat turnover tax for traders)
    comp_tax_paise = round(total_turnover * 0.01)
    cmp08 = {
        "period": fp,
        "gstin": store["gstin"] or "UNREGISTERED",
        "taxable_turnover_paise": total_turnover,
        "composition_rate_pct": 1.0,
        "cgst_payable_paise": comp_tax_paise // 2,
        "sgst_payable_paise": comp_tax_paise - (comp_tax_paise // 2),
        "total_payable_paise": comp_tax_paise,
    }

    gstr4 = {
        "fy": "2026-27",
        "annual_outward_turnover_paise": total_turnover,
        "composition_tax_paise": comp_tax_paise,
        "bill_count": len(bills),
    }

    gstr3b = {
        "period": fp,
        "outward_taxable_paise": total_taxable,
        "output_cgst_paise": total_cgst,
        "output_sgst_paise": total_sgst,
        "output_total_tax_paise": total_cgst + total_sgst,
    }

    return {
        "period": fp,
        "tax_mode": store["tax_mode"],
        "bill_count": len(bills),
        "gstr1": gstr1,
        "gstr3b": gstr3b,
        "cmp08": cmp08,
        "gstr4": gstr4,
    }


def generate_tally_xml(conn: sqlite3.Connection, period_yyyy_mm: str | None = None) -> str:
    store = dict(conn.execute("SELECT * FROM store WHERE id = 1").fetchone())
    fp = period_yyyy_mm or datetime.now(timezone.utc).strftime("%Y-%m")
    bills = conn.execute(
        "SELECT * FROM bills WHERE strftime('%Y-%m', created_at) = ? ORDER BY created_at ASC",
        (fp,),
    ).fetchall()

    root = ET.Element("ENVELOPE")
    header = ET.SubElement(root, "HEADER")
    ET.SubElement(header, "TALLYREQUEST").text = "Import Data"
    body = ET.SubElement(root, "BODY")
    imp = ET.SubElement(body, "IMPORTDATA")
    req_desc = ET.SubElement(imp, "REQUESTDESC")
    ET.SubElement(req_desc, "REPORTNAME").text = "Vouchers"
    static_vars = ET.SubElement(req_desc, "STATICVARIABLES")
    ET.SubElement(static_vars, "SVCURRENTCOMPANY").text = store["name"]
    req_data = ET.SubElement(imp, "REQUESTDATA")

    for b in bills:
        msg = ET.SubElement(req_data, "TALLYMESSAGE", {"xmlns:UDF": "TallyUDF"})
        vch = ET.SubElement(msg, "VOUCHER", {"VCHTYPE": "Sales", "ACTION": "Create"})
        ET.SubElement(vch, "DATE").text = b["created_at"][:10].replace("-", "")
        ET.SubElement(vch, "VOUCHERTYPENAME").text = "Sales"
        ET.SubElement(vch, "VOUCHERNUMBER").text = b["bill_no"]
        party = b["buyer_name_snapshot"] or "Cash"
        ET.SubElement(vch, "PARTYLEDGERNAME").text = party
        ET.SubElement(vch, "NARRATION").text = f"KiranaPulse POS Bill {b['bill_no']} ({b['tax_mode']})"

        # Party debit
        le_party = ET.SubElement(vch, "ALLLEDGERENTRIES.LIST")
        ET.SubElement(le_party, "LEDGERNAME").text = party
        ET.SubElement(le_party, "ISDEEMEDPOSITIVE").text = "Yes"
        ET.SubElement(le_party, "AMOUNT").text = f"-{b['total_paise'] / 100:.2f}"

        # Sales credit
        le_sales = ET.SubElement(vch, "ALLLEDGERENTRIES.LIST")
        ET.SubElement(le_sales, "LEDGERNAME").text = "Local Sales"
        ET.SubElement(le_sales, "ISDEEMEDPOSITIVE").text = "No"
        ET.SubElement(le_sales, "AMOUNT").text = f"{b['subtotal_paise'] / 100:.2f}"

        if b["cgst_paise"] > 0:
            le_c = ET.SubElement(vch, "ALLLEDGERENTRIES.LIST")
            ET.SubElement(le_c, "LEDGERNAME").text = "Output CGST"
            ET.SubElement(le_c, "ISDEEMEDPOSITIVE").text = "No"
            ET.SubElement(le_c, "AMOUNT").text = f"{b['cgst_paise'] / 100:.2f}"
        if b["sgst_paise"] > 0:
            le_s = ET.SubElement(vch, "ALLLEDGERENTRIES.LIST")
            ET.SubElement(le_s, "LEDGERNAME").text = "Output SGST"
            ET.SubElement(le_s, "ISDEEMEDPOSITIVE").text = "No"
            ET.SubElement(le_s, "AMOUNT").text = f"{b['sgst_paise'] / 100:.2f}"

    return ET.tostring(root, encoding="unicode", xml_declaration=True)
