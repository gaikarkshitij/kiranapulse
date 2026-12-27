from __future__ import annotations

import asyncio
from app import db
from app.services import ai_engine, search


def test_hinglish_devanagari_fuzzy_search_accuracy(isolated_env):
    queries = [
        ("chini", "Sugar"),
        ("cheeni", "Sugar"),
        ("चीनी", "Sugar"),
        ("shakkar", "Sugar"),
        ("sarson tel", "Mustard Oil"),
        ("सरसों तेल", "Mustard Oil"),
        ("aata", "Atta"),
        ("आटा", "Atta"),
        ("chawal", "Rice"),
        ("toor dal", "Toor"),
        ("namak", "Salt"),
        ("chai patti", "Tea"),
        ("surf", "Surf"),
        ("sabun", "Soap"),
        ("doodh", "Milk"),
        ("ghee", "Ghee"),
        ("besan", "Besan"),
        ("poha", "Poha"),
        ("suji", "Suji"),
        ("maggi", "Maggi"),
    ]
    hits = 0
    with db.db_session(isolated_env) as conn:
        for q, expected_substr in queries:
            res = search.search_products(conn, q, limit=3)
            if any(expected_substr.lower() in r["name"].lower() for r in res):
                hits += 1
    assert hits / len(queries) >= 0.95


def test_ai_engine_all_tasks_deterministic_and_honest(isolated_env):
    with db.db_session(isolated_env) as conn:
        status = ai_engine.get_ai_status(conn)
        model_ids = [m["id"] for m in status["models"]]
        assert "litert-community/gemma-4-E2B-it-litert-lm" in model_ids
        assert "google/gemma-4-E2B-it" in model_ids
        assert "google/gemma-4-E2B" in model_ids

        # Parse Hinglish WhatsApp order
        parsed = asyncio.run(ai_engine.parse_order_text(conn, "2 kg chini, 1 litre sarson tel, ₹50 poha", prefer_llm=False))
        assert parsed["is_llm"] is False
        assert parsed["engine_used"] == "local_deterministic"
        assert len(parsed["items"]) == 3
        assert all(it["matched"] for it in parsed["items"])

        # Craft nudge
        hh_id = conn.execute("SELECT id FROM households WHERE status = 'active' LIMIT 1").fetchone()["id"]
        nudge = asyncio.run(
            ai_engine.craft_nudge_message(
                conn,
                hh_id,
                [{"canonical_name": "Sugar", "hindi_name": "चीनी", "suggested_qty_bu": 2000, "base_unit": "g"}],
                language="hinglish",
                prefer_llm=False,
            )
        )
        assert "STOP" in nudge["message_text"]
        assert nudge["is_llm"] is False

        # Munim chat grounded in SQLite
        chat = asyncio.run(ai_engine.munim_chat(conn, "30 din se zyada udhaar kiska hai?", prefer_llm=False))
        assert "₹" in chat["reply"]
        assert chat["is_llm"] is False

        # Classify SKU
        cls = asyncio.run(ai_engine.classify_sku(conn, "Patanjali Mustard Oil 1L", is_loose=False, prefer_llm=False))
        assert cls["suggestion"]["staple_group_id"] == "STAPLE_OIL_MUSTARD"
        assert cls["suggestion"]["gst_rate_bp"] == 500


def test_cloud_gemma_api_engine_auto_selection_and_fallback(isolated_env, monkeypatch):
    import httpx

    monkeypatch.setenv("GEMINI_API_KEY", "test-cloud-gemma-key")
    monkeypatch.setenv("K_SERVICE", "kiranapulse")

    class _FakeResp:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            return {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": "Namaste! Aaj ka total udhaar ₹12,500 hai."}
                            ]
                        }
                    }
                ]
            }

    called_urls: list[str] = []

    def _fake_post(url, headers=None, json=None, timeout=None):
        called_urls.append(url)
        assert headers["x-goog-api-key"] == "test-cloud-gemma-key"
        return _FakeResp()

    monkeypatch.setattr(httpx, "post", _fake_post)

    with db.db_session(isolated_env) as conn:
        status = ai_engine.get_ai_status(conn)
        assert status["cloud_gemma_configured"] is True
        assert status["running_on_cloud_run"] is True
        assert status["effective_backend"] == "cloud_gemma_api"
        model_ids = [m["id"] for m in status["models"]]
        assert "gemma-4-26b-a4b-it" in model_ids
        assert "gemma-3-4b-it" in model_ids

        chat = asyncio.run(ai_engine.munim_chat(conn, "Aaj ka udhaar batao", prefer_llm=True))
        assert chat["is_llm"] is True
        assert chat["engine_used"] == "cloud_gemma_api"
        assert chat["model_id"] == "gemma-4-26b-a4b-it"
        assert "₹12,500" in chat["reply"]
        assert len(called_urls) == 1
        assert "gemma-4-26b-a4b-it:generateContent" in called_urls[0]
