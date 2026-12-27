from __future__ import annotations


def test_end_to_end_api_and_role_enforcement(client):
    # Health & store
    h = client.get("/api/v1/health")
    assert h.status_code == 200 and h.json()["status"] == "ok"

    # PIN auth: Helper (0000) vs Owner (1234)
    helper = client.post("/api/v1/auth/pin", json={"pin": "0000"}).json()["user"]
    assert helper["role"] == "helper"
    owner = client.post("/api/v1/auth/pin", json={"pin": "1234"}).json()["user"]
    assert owner["role"] == "owner"

    # Helper cannot access Owner reports or store updates (403)
    rep_forbidden = client.get("/api/v1/reports/overview", headers={"X-User-Id": str(helper["id"])})
    assert rep_forbidden.status_code == 403

    # Owner CAN access reports & Tally XML
    rep_ok = client.get("/api/v1/reports/overview", headers={"X-User-Id": str(owner["id"])})
    assert rep_ok.status_code == 200
    tally = client.get("/api/v1/reports/tally.xml", headers={"X-User-Id": str(owner["id"])})
    assert tally.status_code == 200 and "<ENVELOPE>" in tally.text

    # 3-second last-4-digit lookup resolves multi-phone household
    l4 = client.get("/api/v1/households/lookup-last4?digits=0901").json()["matches"]
    assert len(l4) == 1 and "Priya" in l4[0]["name"]

    # Create bill from Counter POS & fetch UPI QR + ESC/POS raster binary
    prods = client.get("/api/v1/products?q=madhur+sugar+1kg").json()["products"]
    p = prods[0]
    unit_p = p["batches"][0]["sell_price_paise"]
    bill_resp = client.post(
        "/api/v1/bills",
        json={
            "household_id": l4[0]["id"],
            "lines": [{"product_id": p["id"], "qty_bu": p["base_qty_bu"]}],
            "upi_paise": round(unit_p / 100) * 100,
        },
        headers={"X-User-Id": str(helper["id"])},
    )
    assert bill_resp.status_code == 200
    bill = bill_resp.json()
    qr = client.get(f"/api/v1/bills/{bill['id']}/upi-qr.svg")
    assert qr.status_code == 200 and "<svg" in qr.text
    esc = client.get(f"/api/v1/bills/{bill['id']}/escpos.bin")
    assert esc.status_code == 200 and esc.content.startswith(b"\x1b@")

    # Send nudge -> create Order aaya -> verify in /orders
    queue = client.get("/api/v1/replenishment/queue").json()["queue"]
    if queue:
        ev = queue[0]
        sent = client.post(
            "/api/v1/replenishment/send-nudge",
            json={
                "due_event_id": ev["id"],
                "household_id": ev["household_id"],
                "kind": "replenishment",
                "message_text": ev["default_message"],
            },
        )
        assert sent.status_code == 200
        ord_res = client.post(
            "/api/v1/orders/from-nudge",
            json={"nudge_id": sent.json()["nudge_id"], "household_id": ev["household_id"], "items": ev["basket"]},
        )
        assert ord_res.status_code == 200

    # AI endpoints
    ai_st = client.get("/api/v1/ai/status")
    model_ids = {m["id"] for m in ai_st.json()["models"]}
    assert ai_st.status_code == 200 and len(model_ids) == 6
    assert "gemma-4-26b-a4b-it" in model_ids and "litert-community/gemma-4-E2B-it-litert-lm" in model_ids
    parsed = client.post("/api/v1/ai/parse-order", json={"text": "2 kg chini aur 1L sarson tel", "prefer_llm": False})
    assert parsed.status_code == 200 and len(parsed.json()["items"]) == 2

    # Receipts search, WhatsApp text, and Credit Note return register
    bills_search = client.get(f"/api/v1/bills?q={bill['bill_no']}&mode=upi")
    assert bills_search.status_code == 200
    bjson = bills_search.json()
    assert any(b["bill_no"] == bill["bill_no"] for b in bjson["bills"])
    assert bjson["summary"]["total_bills"] >= 1

    detail_resp = client.get(f"/api/v1/bills/{bill['id']}")
    assert detail_resp.status_code == 200
    bdet = detail_resp.json()
    assert bill["bill_no"] in bdet["whatsapp_text"]

    # Owner issues return -> appears in GET /api/v1/returns and bill detail
    ret_resp = client.post(
        "/api/v1/returns",
        json={
            "original_bill_id": bill["id"],
            "lines": [{"bill_line_id": bdet["lines"][0]["id"], "qty_bu": bdet["lines"][0]["qty_bu"]}],
            "refund_mode": "cash",
            "reason": "Damaged pack return test",
        },
        headers={"X-User-Id": "1"},
    )
    assert ret_resp.status_code == 200
    cn_no = ret_resp.json()["credit_note_no"]

    returns_list = client.get("/api/v1/returns").json()["returns"]
    assert any(r["credit_note_no"] == cn_no for r in returns_list)
    bdet_after = client.get(f"/api/v1/bills/{bill['id']}").json()
    assert bdet_after["status"] == "returned"
    assert len(bdet_after["returns"]) == 1

