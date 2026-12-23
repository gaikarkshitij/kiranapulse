from __future__ import annotations

from datetime import date, timedelta
from app import db
from app.services import messaging, replenishment


def test_two_day_merge_and_ration_detector():
    d0 = date(2026, 8, 4)
    # Two purchases 1 day apart merge into one
    merged = replenishment._merge_two_day_purchases([(d0, 1000, 4800), (d0 + timedelta(days=1), 1000, 4800), (d0 + timedelta(days=28), 2000, 9600)])
    assert len(merged) == 2
    assert merged[0][1] == 2000

    # Monthly ration detector: 4 dates around 4th-6th of consecutive months
    ration_dates = [date(2026, 8, 5), date(2026, 9, 4), date(2026, 10, 6), date(2026, 11, 5)]
    dom = replenishment._detect_ration_day(ration_dates)
    assert dom is not None and 3 <= dom <= 7


def test_seeded_predictions_holdout_and_governance(isolated_env):
    with db.db_session(isolated_env) as conn:
        # Check deterministic SHA-256 holdout
        arm1 = replenishment.assign_holdout_arm(10, "2026-W49", "salt", 15)
        arm2 = replenishment.assign_holdout_arm(10, "2026-W49", "salt", 15)
        assert arm1 == arm2

        # Check queue only exposes treatment arm & active households
        q = messaging.get_morning_queue(conn)
        assert len(q["queue"]) >= 4
        assert all(item["arm"] == "treatment" for item in q["queue"])
        assert all(item["household_status"] == "active" for item in q["queue"])

        # Check leakage win-back populated
        leak = replenishment.get_leakage_winback(conn)
        assert len(leak) >= 2

        # Check lift metrics & model governance
        lift = replenishment.get_lift_metrics(conn)
        assert lift["n_treatment"] > 0 and lift["n_holdout"] > 0
        assert lift["lift_pp"] > 0
        assert lift["governance"] is not None
        assert lift["governance"]["sample_size"] > 0


def test_messaging_guardrails_optout_and_quiet_hours(isolated_env):
    with db.db_session(isolated_env) as conn:
        # Opted-out household must be blocked
        opted_out_hh = conn.execute("SELECT id FROM households WHERE status = 'opted_out' LIMIT 1").fetchone()["id"]
        guard = messaging.check_guardrails(conn, opted_out_hh, "replenishment", local_hour=11)
        assert guard["allowed"] is False

        # Active household blocked during quiet hours (22:00) when demo override is off
        conn.execute("UPDATE store SET quiet_override_for_demo = 0 WHERE id = 1")
        active_hh = conn.execute("SELECT id FROM households WHERE status = 'active' LIMIT 1").fetchone()["id"]
        guard_night = messaging.check_guardrails(conn, active_hh, "replenishment", local_hour=22)
        assert guard_night["allowed"] is False and guard_night.get("quiet_hours_blocked") is True
