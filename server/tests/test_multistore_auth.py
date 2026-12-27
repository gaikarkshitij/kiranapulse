from __future__ import annotations

import pytest


def _mock_verifier(tokens: dict[str, dict]):
    def _verify(token: str) -> dict:
        from app.services.firebase_auth import FirebaseAuthError

        if token not in tokens:
            raise FirebaseAuthError("Invalid mock Firebase token.")
        return tokens[token]

    return _verify


def test_multistore_tenant_isolation_and_auth(client, monkeypatch):
    from app.routers import deps
    from app.services import firebase_auth

    tokens = {
        "tok-alice": {
            "uid": "uid-alice-001",
            "email": "alice@example.com",
            "email_verified": True,
            "name": "Alice Gupta",
            "picture": "",
        },
        "tok-bob": {
            "uid": "uid-bob-002",
            "email": "bob@example.com",
            "email_verified": True,
            "name": "Bob Verma",
            "picture": "",
        },
    }
    verifier = _mock_verifier(tokens)
    monkeypatch.setattr(firebase_auth, "verify_firebase_id_token", verifier)
    monkeypatch.setattr(deps, "verify_firebase_id_token", verifier)

    # 1. Default Demo Store still works with zero auth headers
    demo_store = client.get("/api/v1/store")
    assert demo_store.status_code == 200
    assert "Sharma Kirana" in demo_store.json()["store"]["name"]

    # 2. Accessing a custom store without Bearer token returns 401
    unauth = client.get("/api/v1/store", headers={"X-Store-Id": "gupta-mart-1001"})
    assert unauth.status_code == 401

    # 3. Uninitialized custom store with valid token returns 404 + X-Tenant-Needs-Sync
    unsynced = client.get(
        "/api/v1/store",
        headers={"X-Store-Id": "gupta-mart-1001", "Authorization": "Bearer tok-alice"},
    )
    assert unsynced.status_code == 404
    assert unsynced.headers.get("x-tenant-needs-sync") == "1"

    # 4. Alice creates her own Kirana store (seeded with 46 starter SKUs, clean 0 bills)
    sync_resp = client.post(
        "/api/v1/tenant/sync",
        headers={"Authorization": "Bearer tok-alice"},
        json={
            "store_id": "gupta-mart-1001",
            "name": "Gupta Super Kirana",
            "owner_name": "Alice Gupta",
            "phone": "9811223344",
            "address": "Plot 9, Civil Lines, Jaipur",
            "state_code": "08",
            "gstin": "08AAACG1234F1Z5",
            "tax_mode": "regular",
            "upi_vpa": "guptakir@okhdfcbank",
            "lang": "hinglish",
            "delivery_enabled": True,
            "seed_sample_catalog": True,
        },
    )
    assert sync_resp.status_code == 200
    body = sync_resp.json()
    assert body["created"] is True
    assert body["store"]["name"] == "Gupta Super Kirana"
    assert body["active_user"]["name"] == "Alice Gupta"

    alice_headers = {
        "X-Store-Id": "gupta-mart-1001",
        "Authorization": "Bearer tok-alice",
    }

    # Verify Alice has 53 starter products and 0 demo households/bills
    prods = client.get("/api/v1/products", headers=alice_headers)
    assert prods.status_code == 200
    assert len(prods.json()["products"]) == 53

    households = client.get("/api/v1/households", headers=alice_headers)
    assert households.status_code == 200
    assert len(households.json()["households"]) == 0

    # Alice creates a custom household in her store
    hh_resp = client.post(
        "/api/v1/households",
        headers=alice_headers,
        json={
            "name": "Mehta Parivar",
            "primary_phone": "9820011223",
            "lang": "hinglish",
        },
    )
    assert hh_resp.status_code == 200

    # 5. Cross-tenant isolation: Bob using Alice's exact store_id CANNOT access Alice's SQLite DB!
    bob_headers = {
        "X-Store-Id": "gupta-mart-1001",
        "Authorization": "Bearer tok-bob",
    }
    bob_probe = client.get("/api/v1/store", headers=bob_headers)
    assert bob_probe.status_code == 404

    # 6. Bob creates an empty-catalog store with the same slug; isolated from Alice & Demo
    bob_sync = client.post(
        "/api/v1/tenant/sync",
        headers={"Authorization": "Bearer tok-bob"},
        json={
            "store_id": "gupta-mart-1001",
            "name": "Verma Kirana Corner",
            "owner_name": "Bob Verma",
            "phone": "9876543210",
            "address": "Lane 2, Pune",
            "state_code": "27",
            "gstin": "",
            "tax_mode": "unregistered",
            "upi_vpa": "",
            "lang": "english",
            "delivery_enabled": False,
            "seed_sample_catalog": False,
        },
    )
    assert bob_sync.status_code == 200
    assert bob_sync.json()["store"]["name"] == "Verma Kirana Corner"
    bob_prods = client.get("/api/v1/products", headers=bob_headers)
    assert bob_prods.status_code == 200
    assert len(bob_prods.json()["products"]) == 0
    bob_hh = client.get("/api/v1/households", headers=bob_headers)
    assert len(bob_hh.json()["households"]) == 0

    # Alice's store still has her household & 53 products untouched
    assert len(client.get("/api/v1/households", headers=alice_headers).json()["households"]) == 1
    assert len(client.get("/api/v1/products", headers=alice_headers).json()["products"]) == 53

    # 7. Demo reset is blocked on custom stores
    reset_custom = client.post("/api/v1/demo/reset", headers=alice_headers)
    assert reset_custom.status_code == 400

    # 8. Alice can delete her tenant workspace cleanly
    del_resp = client.delete("/api/v1/tenant/gupta-mart-1001", headers={"Authorization": "Bearer tok-alice"})
    assert del_resp.status_code == 200
    assert del_resp.json()["removed_local_files"] is True
    assert client.get("/api/v1/store", headers=alice_headers).status_code == 404
