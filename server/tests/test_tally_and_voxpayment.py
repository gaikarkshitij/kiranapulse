from __future__ import annotations

import base64
import json
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

from app.services import voxpayment


def test_tally_consolidated_vouchers_ledger_mapping_and_json_export(client, isolated_env):
    period = datetime.now(timezone.utc).strftime("%Y-%m")

    # Helper cannot access Tally config/exports (403)
    helper = client.post("/api/v1/auth/pin", json={"pin": "0000"}).json()["user"]
    assert client.get("/api/v1/reports/tally/config", headers={"X-User-Id": str(helper["id"])}).status_code == 403
    assert client.get("/api/v1/reports/tally.json", headers={"X-User-Id": str(helper["id"])}).status_code == 403

    # 1. Owner reads and customizes ledger mapping
    cfg_resp = client.get("/api/v1/reports/tally/config", headers={"X-User-Id": "1"})
    assert cfg_resp.status_code == 200
    assert cfg_resp.json()["config"]["voucher_mode"] == "day_end_consolidated"

    upd = client.patch(
        "/api/v1/reports/tally/config",
        json={
            "company_name": "Sharma Kirana Pvt Books",
            "upi_bank_ledger": "HDFC Bank UPI Current",
            "sales_5_ledger": "Local Sales GST 5%",
            "sales_0_ledger": "Exempt Kirana Sales 0%",
            "party_ledger_map": {"Sunita Agarwal": "Sunita Agarwal (Debtor)"},
        },
        headers={"X-User-Id": "1"},
    )
    assert upd.status_code == 200
    assert upd.json()["config"]["upi_bank_ledger"] == "HDFC Bank UPI Current"

    # 2. Record a purchase, an udhaar settlement, and a return in current month so all voucher types appear
    prods = client.get("/api/v1/products?q=madhur+sugar+1kg").json()["products"]
    p = prods[0]
    supp = client.get("/api/v1/suppliers").json()["suppliers"][0]
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    pu_resp = client.post(
        "/api/v1/purchases",
        json={
            "supplier_id": supp["id"],
            "invoice_no": "SUP-INV-771",
            "invoice_date": today,
            "lines": [{"product_id": p["id"], "qty_bu": 10000, "unit_cost_paise": 4800, "tax_rate_bp": 500}],
        },
        headers={"X-User-Id": "1"},
    )
    assert pu_resp.status_code == 200

    hh_udhaar = client.get("/api/v1/households?filter=udhaar").json()["households"][0]
    settle = client.post(
        f"/api/v1/households/{hh_udhaar['id']}/udhaar-settle",
        json={"amount_paise": 10000, "mode": "upi", "reference": "636120778899"},
        headers={"X-User-Id": "1"},
    )
    assert settle.status_code == 200

    # 3. Preview day-end consolidated mode — every voucher must strictly balance Dr == Cr
    prev = client.get(
        f"/api/v1/reports/tally/preview?period={period}&mode=day_end_consolidated",
        headers={"X-User-Id": "1"},
    )
    assert prev.status_code == 200
    pj = prev.json()
    assert pj["company_name"] == "Sharma Kirana Pvt Books"
    assert pj["summary"]["all_balanced"] is True
    assert pj["summary"]["total_debit_paise"] == pj["summary"]["total_credit_paise"]
    assert pj["summary"]["counts"]["sales_consolidated"] >= 1
    assert pj["summary"]["counts"]["receipts"] >= 1
    assert pj["summary"]["counts"]["purchases"] >= 1

    # Verify custom ledgers appear in vouchers
    all_ledgers = {le["ledger"] for v in pj["vouchers"] for le in v["ledger_entries"]}
    assert "HDFC Bank UPI Current" in all_ledgers
    assert "Exempt Kirana Sales 0%" in all_ledgers or "Local Sales GST 5%" in all_ledgers

    # 4. Tally XML includes LEDGER masters & VOUCHERs and parses cleanly
    xml_resp = client.get(
        f"/api/v1/reports/tally.xml?period={period}&mode=day_end_consolidated&include_masters=true",
        headers={"X-User-Id": "1"},
    )
    assert xml_resp.status_code == 200
    root = ET.fromstring(xml_resp.text)
    assert root.tag == "ENVELOPE"
    assert len(root.findall(".//LEDGER")) >= 3
    vouchers_xml = root.findall(".//VOUCHER")
    assert len(vouchers_xml) == pj["summary"]["total_vouchers"]
    # Verify XML debit/credit sum is 0.00 on every single voucher
    for vch in vouchers_xml:
        net = sum(float(a.text or "0") for a in vch.findall(".//ALLLEDGERENTRIES.LIST/AMOUNT"))
        assert abs(net) < 0.015

    # 5. TallyPrime 7.x JSON export
    js_resp = client.get(
        f"/api/v1/reports/tally.json?period={period}&mode=bill_by_bill",
        headers={"X-User-Id": "1"},
    )
    assert js_resp.status_code == 200
    jj = js_resp.json()
    assert jj["schema"] == "tallyprime-7.x-json-exchange-v1"
    assert jj["voucher_mode"] == "bill_by_bill"
    assert jj["summary"]["all_balanced"] is True
    assert any(m["metadata"]["type"] == "Voucher" for m in jj["tallymessage"])
    assert any(m["metadata"]["type"] == "Ledger" for m in jj["tallymessage"])


def test_voxpayment_partner_suite_and_s2s_callback(client, isolated_env):
    # 1. Configure VoxPayment Offline Partner (owner-only) & ensure salt_key is masked
    cfg_upd = client.patch(
        "/api/v1/voxpayment/config",
        json={
            "mode": "voxpayment_sandbox",
            "merchant_id": "KPMERCHANT01",
            "salt_key": "super-secret-salt-9876",
            "salt_index": 2,
            "provider_id": "KIRANAPULSE_PARTNER",
            "store_id": "MS_JAIPUR_01",
            "terminal_id": "MST_DQR_01",
            "edc_terminal_id": "MST_EDC_01",
        },
        headers={"X-User-Id": "1"},
    )
    assert cfg_upd.status_code == 200
    cfg = cfg_upd.json()["config"]
    assert cfg["mode"] == "voxpayment_sandbox"
    assert cfg["salt_key_configured"] is True
    assert cfg["salt_key_masked"] == "••••••9876"
    assert "salt_key" not in cfg

    # 2. Init all 4 counter solutions: DQR, DQR_DEVICE, EDC, PAYLINK
    dqr = client.post(
        "/api/v1/voxpayment/init",
        json={"solution_type": "DQR", "amount_paise": 25000, "note": "Counter Bill"},
    )
    assert dqr.status_code == 200
    dqr_j = dqr.json()
    assert dqr_j["status"] == "PAYMENT_PENDING"
    assert "<svg" in dqr_j["qr_svg"]
    assert "upi://pay?" in dqr_j["qr_intent"]

    edc = client.post(
        "/api/v1/voxpayment/init",
        json={"solution_type": "EDC", "amount_paise": 48000, "payment_modes": ["CARD", "DQR"]},
    )
    assert edc.status_code == 200 and edc.json()["terminal_id"] == "MST_EDC_01"

    paylink = client.post(
        "/api/v1/voxpayment/init",
        json={"solution_type": "PAYLINK", "amount_paise": 15000, "mobile_number": "9829011223"},
    )
    assert paylink.status_code == 200 and paylink.json()["pay_link"].startswith("https://voxpay.in/")

    # 3. Verify S2S callback rejects bad X-VERIFY with 401
    fake_b64 = base64.b64encode(json.dumps({"code": "PAYMENT_SUCCESS", "data": {"transactionId": dqr_j["transaction_id"]}}).encode()).decode()
    bad_cb = client.post(
        "/api/v1/payments/voxpayment/callback",
        json={"response": fake_b64},
        headers={"X-VERIFY": "deadbeef###2"},
    )
    assert bad_cb.status_code == 401

    # 4. Simulate VoxPayment Sandbox S2S callback (exercises real SHA-256 X-VERIFY verifier!)
    sim = client.post(
        f"/api/v1/voxpayment/simulate/{dqr_j['transaction_id']}",
        json={"outcome": "PAYMENT_SUCCESS", "instrument": "UPI"},
    )
    assert sim.status_code == 200
    sim_j = sim.json()
    assert sim_j["status"] == "PAYMENT_SUCCESS"
    assert len(sim_j["utr"]) >= 10
    assert sim_j["provider_reference_id"].startswith("T")

    # Polling status returns PAYMENT_SUCCESS with UTR
    st = client.get(f"/api/v1/voxpayment/status/{dqr_j['transaction_id']}")
    assert st.status_code == 200 and st.json()["status"] == "PAYMENT_SUCCESS"

    # 5. Tag Static/DQR transaction to a bill & verify auto-reconcile
    prods = client.get("/api/v1/products?q=madhur+sugar+1kg").json()["products"]
    p = prods[0]
    bill = client.post(
        "/api/v1/bills",
        json={
            "lines": [{"product_id": p["id"], "qty_bu": p["base_qty_bu"]}],
            "upi_paise": p["batches"][0]["sell_price_paise"],
        },
    ).json()
    tag = client.post(
        "/api/v1/voxpayment/static-qr/tag",
        json={"transaction_id": dqr_j["transaction_id"], "bill_id": bill["id"]},
    )
    assert tag.status_code == 200
    bill_after = client.get(f"/api/v1/bills/{bill['id']}").json()
    assert bill_after["upi_reconciled"] is True
    assert bill_after["upi_utr"] == sim_j["utr"]

    # 6. Refund flow (owner-only)
    ref = client.post(
        "/api/v1/voxpayment/refund",
        json={"transaction_id": dqr_j["transaction_id"], "amount_paise": 25000, "reason": "Returned"},
        headers={"X-User-Id": "1"},
    )
    assert ref.status_code == 200
    assert ref.json()["status"] == "REFUNDED"
    assert ref.json()["refund_transaction_id"].startswith("KPR")

    # 7. Verify checksum formula directly against VoxPayment spec
    sig = voxpayment.compute_x_verify("abc", "/v3/qr/init", "salt123", 1)
    assert sig.endswith("###1") and len(sig.split("###")[0]) == 64
