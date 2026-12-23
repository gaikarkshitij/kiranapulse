from __future__ import annotations

import xml.etree.ElementTree as ET
from app import db
from app.models import BillLineInput, CreateBillRequest, CreateReturnRequest, ReturnLineInput
from app.services import backup, billing, compliance, gst_export


def test_udhaar_and_stock_invariants(isolated_env):
    with db.db_session(isolated_env) as conn:
        # Check seeded invariants
        mismatches = conn.execute(
            """
            SELECT h.id, COALESCE(vu.balance_paise, 0) AS view_bal,
                   COALESCE((SELECT SUM(debit_paise - credit_paise) FROM udhaar_ledger ul WHERE ul.household_id = h.id), 0) AS ledger_bal
            FROM households h
            LEFT JOIN v_household_udhaar vu ON vu.household_id = h.id
            WHERE view_bal != ledger_bal
            """
        ).fetchall()
        assert len(mismatches) == 0

        neg_stock = conn.execute("SELECT COUNT(*) FROM v_product_stock WHERE stock_bu < 0").fetchone()[0]
        assert neg_stock == 0

        # Create split Cash + UPI + Udhaar bill with amount-based loose sugar (₹50)
        sugar = conn.execute("SELECT id, base_qty_bu FROM products WHERE name LIKE 'Loose Sugar%' LIMIT 1").fetchone()
        hh = conn.execute("SELECT id FROM households WHERE status = 'active' LIMIT 1").fetchone()

        req = CreateBillRequest(
            household_id=hh["id"],
            lines=[BillLineInput(product_id=sugar["id"], amount_paise=5000)],
            cash_paise=2000,
            upi_paise=1000,
            udhaar_paise=2000,
        )
        bill = billing.create_bill(conn, req, by_user_id=1)
        assert bill["total_paise"] == 5000
        assert bill["lines"][0]["qty_bu"] > 0

        # Verify stock view matches sum of stock movements
        stock_check = conn.execute(
            """
            SELECT p.id, vs.stock_bu,
                   (SELECT SUM(qty_bu) FROM stock_movements sm WHERE sm.product_id = p.id) AS raw_sum
            FROM products p JOIN v_product_stock vs ON vs.product_id = p.id
            WHERE vs.stock_bu != raw_sum
            """
        ).fetchall()
        assert len(stock_check) == 0

        # Return part of the line onto udhaar_credit and check ledger reconciles
        ret = billing.create_return(
            conn,
            CreateReturnRequest(
                original_bill_id=bill["id"],
                lines=[ReturnLineInput(bill_line_id=bill["lines"][0]["id"], qty_bu=bill["lines"][0]["qty_bu"] // 2)],
                refund_mode="udhaar_credit",
                reason="Test partial return",
            ),
            by_user_id=1,
        )
        assert ret["total_paise"] > 0

        # Verify udhaar balance equals sum(udhaar_bills) - sum(credits)
        row = conn.execute(
            """
            SELECT vu.balance_paise,
                   (SELECT SUM(debit_paise) FROM udhaar_ledger WHERE household_id = ?) -
                   (SELECT SUM(credit_paise) FROM udhaar_ledger WHERE household_id = ?) AS expected
            FROM v_household_udhaar vu WHERE vu.household_id = ?
            """,
            (hh["id"], hh["id"], hh["id"]),
        ).fetchone()
        assert row["balance_paise"] == row["expected"]


def test_gst_modes_and_exports(isolated_env):
    with db.db_session(isolated_env) as conn:
        # Loose sugar (0%) vs Surf Excel (18%)
        loose_sugar = conn.execute("SELECT id, hsn FROM products WHERE name LIKE 'Loose Sugar%'").fetchone()
        surf = conn.execute("SELECT id, hsn FROM products WHERE name LIKE 'Surf Excel%'").fetchone()
        assert billing.get_effective_tax_rate_bp(conn, loose_sugar["hsn"], "2026-12-07") == 0
        assert billing.get_effective_tax_rate_bp(conn, surf["hsn"], "2026-12-07") == 1800

        # Composition mode charges 0 line tax
        conn.execute("UPDATE store SET tax_mode = 'composition' WHERE id = 1")
        comp_bill = billing.create_bill(
            conn,
            CreateBillRequest(lines=[BillLineInput(product_id=surf["id"], qty_bu=1000)], cash_paise=13800),
            by_user_id=1,
        )
        assert comp_bill["tax_paise"] == 0

        # Restore regular mode
        conn.execute("UPDATE store SET tax_mode = 'regular' WHERE id = 1")
        gst = gst_export.generate_gst_returns(conn)
        assert "gstr1" in gst and "cmp08" in gst and "gstr4" in gst
        assert len(gst["gstr1"]["hsn"]["data"]) > 0

        xml_out = gst_export.generate_tally_xml(conn)
        root = ET.fromstring(xml_out)
        assert root.tag == "ENVELOPE"


def test_dpdp_erasure_b2b_retention_and_udhaar_deferral(isolated_env):
    with db.db_session(isolated_env) as conn:
        # 1. Household with udhaar > 0 must raise UdhaarOutstandingError
        hh_udhaar = conn.execute(
            "SELECT household_id FROM v_household_udhaar WHERE balance_paise > 0 LIMIT 1"
        ).fetchone()["household_id"]
        try:
            compliance.erase_household_pii(conn, hh_udhaar, by_user_id=1)
            assert False, "Expected UdhaarOutstandingError"
        except compliance.UdhaarOutstandingError as exc:
            assert exc.balance_paise > 0

        # 2. B2B household with 0 udhaar: PII erased, B2B GSTIN invoices retained!
        b2b = conn.execute(
            """
            SELECT h.id FROM households h
            JOIN v_household_udhaar vu ON vu.household_id = h.id
            WHERE h.buyer_gstin IS NOT NULL AND vu.balance_paise = 0
            LIMIT 1
            """
        ).fetchone()
        res = compliance.erase_household_pii(conn, b2b["id"], by_user_id=1)
        assert res["status"] == "anonymized"
        assert res["b2b_invoices_retained_72mo"] >= 1
        retained = conn.execute(
            "SELECT buyer_gstin_snapshot FROM bills WHERE household_id = ?", (b2b["id"],)
        ).fetchall()
        assert all(r["buyer_gstin_snapshot"] for r in retained)
        phones = conn.execute("SELECT COUNT(*) FROM household_phones WHERE household_id = ?", (b2b["id"],)).fetchone()[0]
        assert phones == 0


def test_encrypted_backup_and_restore(isolated_env, tmp_path):
    with db.db_session(isolated_env) as conn:
        snap = backup.create_snapshot(conn)
        assert snap["size_bytes"] > 10000
        enc = backup.create_encrypted_backup(conn, "ShopPass2026!", "KP-7429-SHARMA-8814")
        assert enc["filename"].endswith(".kpenc")

    # Wrong passphrase fails
    try:
        backup.verify_and_decrypt_backup(enc["filename"], "WrongPass", "KP-7429-SHARMA-8814")
        assert False, "Expected PermissionError"
    except PermissionError:
        pass

    restored_target = tmp_path / "restored.db"
    res = backup.restore_encrypted_backup(enc["filename"], "ShopPass2026!", "KP-7429-SHARMA-8814", target_db_path=restored_target)
    assert res["integrity_check"] == "ok"
    assert res["bills_count"] > 20
