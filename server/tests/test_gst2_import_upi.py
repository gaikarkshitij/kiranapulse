from __future__ import annotations

import io
import zipfile
from datetime import datetime, timezone

from app import db
from app.services import billing


def _make_minimal_xlsx(rows: list[list[str]]) -> bytes:
    """Build a valid OOXML .xlsx workbook in memory (using inlineStr & numbers) for testing."""
    def col_name(idx: int) -> str:
        s = ""
        n = idx + 1
        while n:
            n, rem = divmod(n - 1, 26)
            s = chr(65 + rem) + s
        return s

    row_xml = []
    for r_idx, row in enumerate(rows, start=1):
        cells = []
        for c_idx, val in enumerate(row):
            ref = f"{col_name(c_idx)}{r_idx}"
            esc = (
                str(val)
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
            )
            cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{esc}</t></is></c>')
        row_xml.append(f'<row r="{r_idx}">{"".join(cells)}</row>')

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"<sheetData>{''.join(row_xml)}</sheetData>"
        "</worksheet>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return buf.getvalue()


def test_gst2_rates_loose_vs_packed_and_bill_titles(client, isolated_env):
    # 1. Tax rates endpoint returns all 4 GST 2.0 slabs: 0%, 5%, 18%, 40%
    tr_resp = client.get("/api/v1/tax-rates")
    assert tr_resp.status_code == 200
    rates = {r["hsn"]: r["rate_bp"] for r in tr_resp.json()["tax_rates"]}
    assert rates["1101-L"] == 0 and rates["1101"] == 500
    assert rates["1006-L"] == 0 and rates["1006"] == 500
    assert rates["0713-L"] == 0 and rates["0713"] == 500
    assert rates["1106-L"] == 0 and rates["1106"] == 500
    assert rates["1104-L"] == 0 and rates["1104"] == 500
    assert rates["1103-L"] == 0 and rates["1103"] == 500
    assert rates["1905-B"] == 0 and rates["1905"] == 500
    assert rates["3401"] == 500 and rates["3306"] == 500 and rates["3305"] == 500
    assert rates["3402"] == 1800
    assert rates["2202"] == 4000

    # 2. Loose vs Packed catalog filter and paired staples exist
    loose_prods = client.get("/api/v1/products?is_loose=true").json()["products"]
    packed_prods = client.get("/api/v1/products?is_loose=false").json()["products"]
    assert len(loose_prods) >= 9
    assert all(p["gst_rate_bp"] == 0 for p in loose_prods)
    assert any("Thums Up" in p["name"] and p["gst_rate_bp"] == 4000 for p in packed_prods)

    loose_sugar = next(p for p in loose_prods if "Loose Sugar" in p["name"])
    packed_sugar = next(p for p in packed_prods if "Madhur Pure Sugar 1kg" in p["name"])
    thums_up = next(p for p in packed_prods if "Thums Up" in p["name"])

    # 3. Regular mode: 0%-only bill -> BILL OF SUPPLY
    b_exempt = client.post(
        "/api/v1/bills",
        json={
            "lines": [{"product_id": loose_sugar["id"], "qty_bu": loose_sugar["base_qty_bu"]}],
            "cash_paise": loose_sugar["batches"][0]["sell_price_paise"],
        },
    ).json()
    assert b_exempt["document_type"] == "bill_of_supply"
    assert b_exempt["document_title"] == "BILL OF SUPPLY"
    assert b_exempt["tax_paise"] == 0
    assert "BILL OF SUPPLY" in b_exempt["whatsapp_text"]

    # 4. Regular mode: mixed 0% + 5% to unregistered buyer -> INVOICE-CUM-BILL OF SUPPLY (Rule 46A)
    mixed_total = loose_sugar["batches"][0]["sell_price_paise"] + packed_sugar["batches"][0]["sell_price_paise"]
    b_mixed = client.post(
        "/api/v1/bills",
        json={
            "lines": [
                {"product_id": loose_sugar["id"], "qty_bu": loose_sugar["base_qty_bu"]},
                {"product_id": packed_sugar["id"], "qty_bu": packed_sugar["base_qty_bu"]},
            ],
            "cash_paise": round(mixed_total / 100) * 100,
        },
    ).json()
    assert b_mixed["document_type"] == "invoice_cum_bill_of_supply"
    assert b_mixed["document_title"] == "INVOICE-CUM-BILL OF SUPPLY"
    assert b_mixed["tax_paise"] > 0

    # 5. Regular mode: all taxable (including 40% slab) -> TAX INVOICE
    b_tax = client.post(
        "/api/v1/bills",
        json={
            "lines": [{"product_id": thums_up["id"], "qty_bu": thums_up["base_qty_bu"]}],
            "cash_paise": thums_up["batches"][0]["sell_price_paise"],
        },
    ).json()
    assert b_tax["document_type"] == "tax_invoice"
    assert b_tax["document_title"] == "TAX INVOICE"
    assert b_tax["lines"][0]["tax_rate_bp"] == 4000

    # 6. Regular mode: mixed 0% + 5% to B2B buyer with GSTIN -> TAX INVOICE
    b2b_hh = client.get("/api/v1/households?filter=b2b").json()["households"][0]
    b_b2b = client.post(
        "/api/v1/bills",
        json={
            "household_id": b2b_hh["id"],
            "lines": [
                {"product_id": loose_sugar["id"], "qty_bu": loose_sugar["base_qty_bu"]},
                {"product_id": packed_sugar["id"], "qty_bu": packed_sugar["base_qty_bu"]},
            ],
            "cash_paise": round(mixed_total / 100) * 100,
        },
    ).json()
    assert b_b2b["document_type"] == "tax_invoice"
    assert b_b2b["document_title"] == "TAX INVOICE"

    # 7. Composition mode -> BILL OF SUPPLY with statutory declaration
    client.patch("/api/v1/store", json={"tax_mode": "composition"}, headers={"X-User-Id": "1"})
    b_comp = client.post(
        "/api/v1/bills",
        json={
            "lines": [{"product_id": packed_sugar["id"], "qty_bu": packed_sugar["base_qty_bu"]}],
            "cash_paise": packed_sugar["batches"][0]["sell_price_paise"],
        },
    ).json()
    assert b_comp["document_title"] == "BILL OF SUPPLY"
    assert "Composition taxable person" in b_comp["document_subtitle"]
    assert b_comp["tax_paise"] == 0

    # 8. Unregistered mode -> RETAIL MEMO
    client.patch("/api/v1/store", json={"tax_mode": "unregistered"}, headers={"X-User-Id": "1"})
    b_unreg = client.post(
        "/api/v1/bills",
        json={
            "lines": [{"product_id": packed_sugar["id"], "qty_bu": packed_sugar["base_qty_bu"]}],
            "cash_paise": packed_sugar["batches"][0]["sell_price_paise"],
        },
    ).json()
    assert b_unreg["document_type"] == "retail_memo"
    assert b_unreg["document_title"] == "RETAIL MEMO"

    # Restore regular mode and verify GSTR-1 strips -L/-B suffixes from hsn_sc
    client.patch("/api/v1/store", json={"tax_mode": "regular"}, headers={"X-User-Id": "1"})
    gstr1 = client.get("/api/v1/reports/gstr1.json", headers={"X-User-Id": "1"}).json()
    assert all("-" not in row["hsn_sc"] for row in gstr1["hsn"]["data"])


def test_excel_and_csv_bulk_import_products_and_udhaar(client, isolated_env):
    # Helper cannot run bulk import (403)
    helper = client.post("/api/v1/auth/pin", json={"pin": "0000"}).json()["user"]
    forbidden = client.post(
        "/api/v1/import/products",
        files={"file": ("items.csv", b"name,sell_price\nTest,50\n", "text/csv")},
        data={"dry_run": "true"},
        headers={"X-User-Id": str(helper["id"])},
    )
    assert forbidden.status_code == 403

    # Templates download cleanly
    assert client.get("/api/v1/import/templates/products.csv").status_code == 200
    assert client.get("/api/v1/import/templates/udhaar.csv").status_code == 200

    # 1. Import products via real .xlsx workbook (dry_run then commit)
    xlsx_bytes = _make_minimal_xlsx(
        [
            ["name", "hindi_name", "is_loose", "hsn", "sell_unit", "mrp", "sell_price", "opening_stock"],
            ["Loose Organic Jaggery", "खुला गुड़", "yes", "1701", "kg", "75", "70", "40"],
            ["Limca Cold Drink 750ml", "लिम्का 750 मिली", "no", "2202", "bottle 750ml", "45", "45", "18"],
            ["", "Bad Row", "no", "1905", "pcs", "10", "10", "5"],  # error row
        ]
    )
    dry = client.post(
        "/api/v1/import/products",
        files={"file": ("kirana_items.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"dry_run": "true", "on_duplicate": "skip"},
        headers={"X-User-Id": "1"},
    )
    assert dry.status_code == 200
    djson = dry.json()
    assert djson["summary"]["to_create"] == 2
    assert djson["summary"]["errors"] == 1
    assert djson["rows"][0]["hsn"] == "1701-L"
    assert djson["rows"][0]["gst_pct"] == 0.0
    assert djson["rows"][1]["gst_pct"] == 40.0

    # Dry run must NOT have inserted items
    assert len(client.get("/api/v1/products?q=Organic+Jaggery").json()["products"]) == 0

    commit = client.post(
        "/api/v1/import/products",
        files={"file": ("kirana_items.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        data={"dry_run": "false", "on_duplicate": "skip"},
        headers={"X-User-Id": "1"},
    )
    assert commit.status_code == 200
    assert commit.json()["summary"]["to_create"] == 2
    jaggery = client.get("/api/v1/products?q=Organic+Jaggery").json()["products"][0]
    assert jaggery["hsn"] == "1701-L" and jaggery["gst_rate_bp"] == 0 and jaggery["stock_bu"] == 40000

    # 2. Import customers + opening udhaar via CSV
    udhaar_csv = (
        "name,phone,opening_udhaar,credit_limit,address,wa_opt_in\n"
        "Mohan Lal Sharma,0000055001,1250.50,5000,Ward 5 Jaipur,yes\n"
        "Sita Devi,0000055002,300,2000,Gali 3,no\n"
        "Invalid Phone,1234,100,2000,Nowhere,no\n"
    ).encode("utf-8")
    u_commit = client.post(
        "/api/v1/import/udhaar",
        files={"file": ("khata.csv", udhaar_csv, "text/csv")},
        data={"dry_run": "false", "on_duplicate": "skip"},
        headers={"X-User-Id": "1"},
    )
    assert u_commit.status_code == 200
    uj = u_commit.json()
    assert uj["summary"]["to_create"] == 2
    assert uj["summary"]["errors"] == 1
    assert uj["summary"]["total_opening_udhaar_paise"] == 155050

    # Verify udhaar balance view matches ledger and DPDP opt-in respected
    mohan = client.get("/api/v1/households?q=0000055001").json()["households"][0]
    sita = client.get("/api/v1/households?q=0000055002").json()["households"][0]
    assert mohan["udhaar_paise"] == 125050 and mohan["status"] == "active"
    assert sita["udhaar_paise"] == 30000 and sita["status"] == "opted_out"


def test_upi_bill_reference_utr_and_day_end_reconciliation(client, isolated_env):
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    # 1. UPI URI carries tr (bill ref) and mc=5411 (grocery MCC)
    uri = billing.build_upi_uri("shop@okaxis", "Sharma Kirana", 15000, "Bill KP2627-00010", tr_ref="KP-REF-10")
    assert "tr=KP-REF-10" in uri and "mc=5411" in uri and "am=150.00" in uri

    # Preview QR accepts tr param
    qr_prev = client.get("/api/v1/upi-preview-qr.svg?amount_paise=15000&tr=KP-TEST-99")
    assert qr_prev.status_code == 200 and "<svg" in qr_prev.text

    # 2. Create 2 UPI bills today: one with counter UTR, one without UTR (pending reconciliation)
    prods = client.get("/api/v1/products?q=madhur+sugar+1kg").json()["products"]
    p = prods[0]
    amt = p["batches"][0]["sell_price_paise"]  # 5500 paise (₹55)

    b1 = client.post(
        "/api/v1/bills",
        json={
            "lines": [{"product_id": p["id"], "qty_bu": p["base_qty_bu"]}],
            "upi_paise": amt,
            "upi_ref": "KP-QR-1001",
            "upi_utr": "636120001111",
        },
    ).json()
    assert b1["upi_ref"] == "KP-QR-1001"
    assert b1["upi_utr"] == "636120001111"
    assert b1["upi_reconciled"] is True
    assert "tr=KP-QR-1001" in b1["upi_uri"]
    assert "636120001111" in b1["whatsapp_text"]

    b2 = client.post(
        "/api/v1/bills",
        json={
            "lines": [{"product_id": p["id"], "qty_bu": p["base_qty_bu"] * 2}],
            "upi_paise": amt * 2,
            "upi_ref": "KP-QR-1002",
        },
    ).json()
    assert b2["upi_ref"] == "KP-QR-1002"
    assert b2["upi_utr"] == ""
    assert b2["upi_reconciled"] is False

    # 3. Upload day-end bank/PSP statement CSV matching b2 by QR ref + 1 extra unmatched credit
    stmt_csv = (
        "date_time,utr,reference,payer,amount,status\n"
        f"{today} 10:30,636120002222,UPI/{b2['upi_ref']}/PAY,Ramesh,{(amt * 2) / 100:.2f},SUCCESS\n"
        f"{today} 12:00,636120009999,WALKIN-NO-BILL,Unknown,99.00,SUCCESS\n"
        f"{today} 12:15,636120008888,FAILED-TXN,Test,55.00,FAILED\n"
    ).encode("utf-8")

    # Dry run first
    rec_dry = client.post(
        "/api/v1/reports/upi-reconciliation/import",
        files={"file": ("bank.csv", stmt_csv, "text/csv")},
        data={"date": today, "dry_run": "true"},
        headers={"X-User-Id": "1"},
    )
    assert rec_dry.status_code == 200
    rd = rec_dry.json()
    assert rd["summary"]["matched_count"] == 1
    assert rd["matched"][0]["match_reason"] == "exact_ref"
    assert rd["summary"]["unmatched_statement_count"] == 1
    assert rd["summary"]["skipped_rows"] == 1

    # Commit reconciliation
    rec_commit = client.post(
        "/api/v1/reports/upi-reconciliation/import",
        files={"file": ("bank.csv", stmt_csv, "text/csv")},
        data={"date": today, "dry_run": "false"},
        headers={"X-User-Id": "1"},
    )
    assert rec_commit.status_code == 200

    # Verify b2 is now reconciled with UTR 636120002222
    b2_after = client.get(f"/api/v1/bills/{b2['id']}").json()
    assert b2_after["upi_reconciled"] is True
    assert b2_after["upi_utr"] == "636120002222"

    # Verify reconciliation GET report shows monthly tracker & unmatched statement entry
    rep = client.get(f"/api/v1/reports/upi-reconciliation?date={today}", headers={"X-User-Id": "1"}).json()
    assert rep["summary"]["unmatched_statement_count"] == 1
    assert rep["monthly_tracker"]["small_merchant_limit_paise"] == 10_000_000
    assert rep["monthly_tracker"]["received_paise"] >= amt * 3

    # Manual UTR update on a bill works
    upd = client.patch(
        f"/api/v1/bills/{b2['id']}/upi-ref",
        json={"utr": "636120002299", "reconciled": True, "note": "Verified on Paytm"},
    )
    assert upd.status_code == 200
    assert upd.json()["upi_utr"] == "636120002299"


def test_mrp_only_no_extra_gst_charged(client, isolated_env):
    # 1. Every seeded SKU must satisfy sell_price <= MRP
    all_prods = client.get("/api/v1/products?limit=200").json()["products"]
    assert len(all_prods) >= 53
    for prod in all_prods:
        for b in prod.get("batches") or []:
            assert b["sell_price_paise"] <= b["mrp_paise"], (
                f"{prod['name']} sell_price {b['sell_price_paise']} exceeds MRP {b['mrp_paise']}"
            )

    # 2. Creating a product with sell_price > MRP must be rejected (HTTP 400)
    bad_prod = client.post(
        "/api/v1/products",
        json={
            "name": "Overpriced Biscuit",
            "hsn": "1905",
            "base_qty_bu": 1,
            "sell_unit": "pkt",
            "mrp_paise": 2000,
            "sell_price_paise": 2500,
        },
        headers={"X-User-Id": "1"},
    )
    assert bad_prod.status_code == 400
    assert "MRP" in bad_prod.json()["detail"]

    # 3. Bulk CSV import must reject rows where sell_price > MRP
    bad_csv = b"name,hsn,sell_unit,mrp,sell_price\nOverpriced Soap,3401,pcs,40,45\nDiscounted Soap,3401,pcs,40,38\n"
    imp = client.post(
        "/api/v1/import/products",
        files={"file": ("mrp_check.csv", bad_csv, "text/csv")},
        data={"dry_run": "true"},
        headers={"X-User-Id": "1"},
    )
    assert imp.status_code == 200
    ij = imp.json()
    assert ij["summary"]["errors"] == 1
    assert ij["summary"]["to_create"] == 1
    assert any("MRP" in e for e in ij["rows"][0]["errors"])

    # 4. Billing above MRP via unit_price_paise_override must be rejected (HTTP 400)
    sugar = client.get("/api/v1/products?q=madhur+sugar+1kg").json()["products"][0]
    mrp = sugar["batches"][0]["mrp_paise"]
    sell = sugar["batches"][0]["sell_price_paise"]
    assert sell < mrp  # Madhur Sugar 1kg is discounted below MRP

    over_bill = client.post(
        "/api/v1/bills",
        json={
            "lines": [
                {
                    "product_id": sugar["id"],
                    "qty_bu": sugar["base_qty_bu"],
                    "unit_price_paise_override": mrp + 500,
                }
            ],
            "cash_paise": mrp + 500,
        },
    )
    assert over_bill.status_code == 400
    assert "MRP" in over_bill.json()["detail"]

    # 5. Billing at discounted price charges customer EXACTLY sell price (NEVER sell + GST!)
    ok_bill = client.post(
        "/api/v1/bills",
        json={
            "lines": [{"product_id": sugar["id"], "qty_bu": sugar["base_qty_bu"]}],
            "cash_paise": sell,
        },
    )
    assert ok_bill.status_code == 200
    bj = ok_bill.json()
    assert bj["total_paise"] == sell
    assert bj["subtotal_paise"] + bj["tax_paise"] == sell
    assert bj["tax_paise"] > 0  # Back-calculated inclusive GST for CA reports
    assert bj["mrp_total_paise"] == mrp
    assert bj["item_discount_paise"] == mrp - sell
    assert bj["total_savings_paise"] == mrp - sell
    assert "Incl. of all taxes" in bj["whatsapp_text"]
    assert "never charged extra" in bj["whatsapp_text"]


def test_demo_phone_numbers_are_strictly_non_live(client, isolated_env):
    """Ensure NO seeded store, supplier, household, or template phone falls in live Indian mobile series (6-9)."""
    store_phone = client.get("/api/v1/store").json()["store"]["phone"]
    assert store_phone.startswith("00000"), f"Demo store phone looks live: {store_phone}"

    suppliers = client.get("/api/v1/suppliers").json()["suppliers"]
    assert len(suppliers) >= 5
    for s in suppliers:
        assert s["phone"].startswith("00000"), f"Demo supplier phone looks live: {s['phone']}"

    hhs = client.get("/api/v1/households?limit=100").json()["households"]
    assert len(hhs) == 30
    for hh in hhs:
        for ph in hh.get("phones") or []:
            assert ph.startswith("00000") and ph[0] not in "6789", f"Demo household phone looks live: {ph}"

    csv_text = client.get("/api/v1/import/templates/udhaar.csv").text
    assert "0000000101" in csv_text
    assert "9829" not in csv_text


