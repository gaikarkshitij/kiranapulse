from __future__ import annotations

import hashlib
import json
import math
import sqlite3
import statistics
from datetime import date, datetime, timedelta, timezone
from typing import Any


def _today_date() -> date:
    return datetime.now(timezone.utc).date()


def _parse_date(s: str) -> date:
    return date.fromisoformat(s[:10])


def _merge_two_day_purchases(purchases: list[tuple[date, int, int]]) -> list[tuple[date, int, int]]:
    """PRD v4.0 §8.3 step 1: Merge purchases of same staple group within 2 days."""
    if not purchases:
        return []
    merged: list[list[Any]] = [[purchases[0][0], purchases[0][1], purchases[0][2]]]
    for dt, qty, val in purchases[1:]:
        prev_dt = merged[-1][0]
        if (dt - prev_dt).days <= 2:
            merged[-1][1] += qty
            merged[-1][2] += val
            merged[-1][0] = dt  # anchor to end of short top-up burst
        else:
            merged.append([dt, qty, val])
    return [(m[0], int(m[1]), int(m[2])) for m in merged]


def _detect_ration_day(distinct_dates: list[date]) -> int | None:
    """PRD v4.0 §8.6: If >=3 of last 4 distinct staple-basket bill dates fall within +-3 days of same day-of-month."""
    if len(distinct_dates) < 3:
        return None
    # Require distinct months or >=14 day gap between dates so weekly visits don't pretend to be monthly ration
    monthly_spaced: list[date] = []
    for d in sorted(distinct_dates):
        if not monthly_spaced or (d - monthly_spaced[-1]).days >= 18:
            monthly_spaced.append(d)
    if len(monthly_spaced) < 3:
        return None
    recent = monthly_spaced[-4:]
    days_of_month = [d.day for d in recent]

    best_center = None
    best_hits = 0
    for candidate in range(1, 29):
        hits = 0
        for dom in days_of_month:
            # circular distance modulo 30 for month-end wrap
            diff = min(abs(dom - candidate), 30 - abs(dom - candidate))
            if diff <= 3:
                hits += 1
        if hits > best_hits:
            best_hits = hits
            best_center = candidate

    if best_hits >= 3 and best_center is not None:
        return best_center
    return None


def _next_occurrence_of_day(day_of_month: int, after_date: date) -> date:
    year, month = after_date.year, after_date.month
    dom = min(day_of_month, 28)
    candidate = date(year, month, dom)
    if candidate < after_date - timedelta(days=2):
        if month == 12:
            candidate = date(year + 1, 1, dom)
        else:
            candidate = date(year, month + 1, dom)
    return candidate


def assign_holdout_arm(household_id: int, due_cycle_id: str, store_salt: str, holdout_pct: int) -> str:
    """Deterministic SHA-256 holdout assignment (PRD v4.0 §8.7)."""
    digest = hashlib.sha256(f"{household_id}:{due_cycle_id}:{store_salt}".encode("utf-8")).hexdigest()
    bucket = int(digest[:8], 16) % 100
    return "holdout" if bucket < holdout_pct else "treatment"


def compute_all_predictions(conn: sqlite3.Connection, ref_date: date | None = None) -> dict[str, Any]:
    today = ref_date or _today_date()
    today_str = today.isoformat()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    store = conn.execute("SELECT * FROM store WHERE id = 1").fetchone()
    lookahead_days = int(store["lookahead_days"])
    holdout_pct = int(store["holdout_pct"])
    store_salt = store["store_salt"]

    groups = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM staple_groups").fetchall()}
    households = [dict(r) for r in conn.execute("SELECT * FROM households WHERE status != 'anonymized'").fetchall()]
    overrides: dict[tuple[int, str], dict[str, Any]] = {}
    for ov in conn.execute("SELECT * FROM household_prediction_overrides").fetchall():
        overrides[(ov["household_id"], ov["staple_group_id"])] = dict(ov)

    # Pull all staple bill lines
    rows = conn.execute(
        """
        SELECT b.id AS bill_id, b.household_id, b.created_at, p.staple_group_id, bl.qty_bu, bl.line_total_paise
        FROM bills b
        JOIN bill_lines bl ON bl.bill_id = b.id
        JOIN products p ON p.id = bl.product_id
        WHERE b.household_id IS NOT NULL
          AND b.status != 'returned'
          AND p.staple_group_id IS NOT NULL
        ORDER BY b.created_at ASC
        """
    ).fetchall()

    hh_group_history: dict[tuple[int, str], list[tuple[date, int, int]]] = {}
    hh_basket_dates: dict[int, set[date]] = {}
    for r in rows:
        dt = _parse_date(r["created_at"])
        hh_id = r["household_id"]
        sg_id = r["staple_group_id"]
        hh_group_history.setdefault((hh_id, sg_id), []).append((dt, int(r["qty_bu"]), int(r["line_total_paise"])))
        hh_basket_dates.setdefault(hh_id, set()).add(dt)

    # Evaluate model governance on past 90 days before updating predictions
    gov = run_model_governance(conn, hh_group_history, hh_basket_dates, today)

    # Clear old predictions for active households and recompute cleanly
    conn.execute("DELETE FROM predictions")

    due_baskets: dict[int, list[dict[str, Any]]] = {}
    predictions_written = 0

    for hh in households:
        hh_id = hh["id"]
        hh_paused_all = overrides.get((hh_id, "*"), {}).get("paused", 0) == 1
        if hh["paused_until"] and hh["paused_until"] >= today_str:
            hh_paused_all = True

        ration_day = hh["manual_ration_day"] or _detect_ration_day(sorted(hh_basket_dates.get(hh_id, set())))

        for sg_id, sg in groups.items():
            raw_hist = hh_group_history.get((hh_id, sg_id), [])
            ov = overrides.get((hh_id, sg_id), {})
            paused = hh_paused_all or ov.get("paused", 0) == 1
            manual_cycle = ov.get("manual_cycle_days")

            if not raw_hist and not manual_cycle:
                continue

            merged = _merge_two_day_purchases(raw_hist)
            method = "baseline"
            long_gaps_filtered = 0
            valid_rates: list[float] = []
            valid_intervals: list[int] = []

            if len(merged) >= 2:
                raw_intervals = [(merged[i + 1][0] - merged[i][0]).days for i in range(len(merged) - 1)]
                running_med = statistics.median(raw_intervals) if raw_intervals else float(sg["default_cycle_days"])
                for i, dt_days in enumerate(raw_intervals):
                    prev_qty = merged[i][1]
                    if dt_days <= 0 or prev_qty <= 0:
                        continue
                    if len(raw_intervals) >= 2 and dt_days > 2.5 * max(running_med, 7.0):
                        long_gaps_filtered += 1
                        continue
                    valid_intervals.append(dt_days)
                    valid_rates.append(dt_days / prev_qty)

            last_dt, last_qty, last_val = merged[-1] if merged else (today, sg["default_qty_bu"], 0)
            cv: float | None = None
            predicted_date: date | None = None
            cycle_days: float | None = None
            confidence = "none"

            if manual_cycle:
                method = "manual"
                cycle_days = float(manual_cycle)
                predicted_date = last_dt + timedelta(days=int(round(cycle_days)))
                confidence = "medium"
            elif len(valid_rates) == 0:
                if len(merged) <= 1 and not ration_day:
                    confidence = "none"
                    predicted_date = None
                elif ration_day and len(merged) >= 1:
                    method = "ration"
                    predicted_date = _next_occurrence_of_day(ration_day, today)
                    cycle_days = 30.0
                    confidence = "draft"
            else:
                recent_rates = valid_rates[-5:]
                d_hat = statistics.median(recent_rates)
                cycle_days = max(3.0, min(180.0, last_qty * d_hat))
                predicted_date = last_dt + timedelta(days=int(round(cycle_days)))

                if len(valid_intervals) == 1:
                    confidence = "draft"
                else:
                    mean_int = statistics.mean(valid_intervals[-5:])
                    stdev_int = statistics.pstdev(valid_intervals[-5:])
                    cv = round(stdev_int / mean_int, 3) if mean_int > 0 else 1.0
                    if len(valid_intervals) >= 4 and cv <= 0.25:
                        confidence = "high"
                    elif len(valid_intervals) >= 3 and cv <= 0.45:
                        confidence = "medium"
                    elif cv > 0.45:
                        confidence = "low"
                    else:
                        confidence = "medium"

                # Monthly-ration snap override if cycle is roughly monthly (18-45d) and ration day detected
                if ration_day is not None and 18.0 <= cycle_days <= 45.0:
                    method = "ration"
                    predicted_date = _next_occurrence_of_day(ration_day, max(today, last_dt + timedelta(days=18)))
                    confidence = "high" if confidence in ("high", "medium") else "medium"

            # Determine status: paused | possible_leakage | due | ok
            status = "ok"
            if paused:
                status = "paused"
            elif predicted_date is not None:
                grace = max(7, int(round(0.5 * (cycle_days or 30))))
                if today > predicted_date + timedelta(days=grace):
                    status = "possible_leakage"
                elif predicted_date <= today + timedelta(days=lookahead_days):
                    status = "due"

            hist_summary = [
                {"date": d.isoformat(), "qty_bu": q, "value_paise": v}
                for d, q, v in merged[-6:]
            ]

            conn.execute(
                """
                INSERT INTO predictions (
                    household_id, staple_group_id, method, predicted_date, cycle_days,
                    last_purchase_date, last_qty_bu, valid_intervals, long_gaps_filtered,
                    cv, confidence, status, history_json, computed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    hh_id,
                    sg_id,
                    method,
                    predicted_date.isoformat() if predicted_date else None,
                    round(cycle_days, 1) if cycle_days is not None else None,
                    last_dt.isoformat() if merged else None,
                    last_qty,
                    len(valid_intervals),
                    long_gaps_filtered,
                    cv,
                    confidence,
                    status,
                    json.dumps(hist_summary),
                    now_iso,
                ),
            )
            predictions_written += 1

            if status == "due" and confidence in ("high", "medium", "low", "draft") and predicted_date is not None:
                due_baskets.setdefault(hh_id, []).append(
                    {
                        "staple_group_id": sg_id,
                        "canonical_name": sg["canonical_name"],
                        "hindi_name": sg["hindi_name"],
                        "base_unit": sg["base_unit"],
                        "suggested_qty_bu": last_qty or sg["default_qty_bu"],
                        "predicted_date": predicted_date.isoformat(),
                        "cycle_days": round(cycle_days, 1) if cycle_days else 30.0,
                        "confidence": confidence,
                        "method": method,
                        "estimated_value_paise": last_val or 12000,
                    }
                )

    # Create consolidated due_events (PRD v4.0 §8.9) with deterministic 15% holdout
    due_created = 0
    for hh_id, basket in due_baskets.items():
        # Skip if household already has an open/sent/snoozed due_event from the last 14 days
        existing_recent = conn.execute(
            """
            SELECT id FROM due_events
            WHERE household_id = ?
              AND status IN ('open', 'sent', 'snoozed')
              AND date(created_at) >= date(?, '-14 days')
            LIMIT 1
            """,
            (hh_id, today_str),
        ).fetchone()
        if existing_recent:
            continue

        earliest_pred = min(item["predicted_date"] for item in basket)
        due_cycle_id = f"{today.year}-W{today.isocalendar().week:02d}"
        # Check exact cycle id not already logged
        dup = conn.execute(
            "SELECT id FROM due_events WHERE household_id = ? AND due_cycle_id = ?",
            (hh_id, due_cycle_id),
        ).fetchone()
        if dup:
            continue

        arm = assign_holdout_arm(hh_id, due_cycle_id, store_salt, holdout_pct)
        confs = [item["confidence"] for item in basket]
        top_conf = "high" if "high" in confs else ("medium" if "medium" in confs else ("low" if "low" in confs else "draft"))
        est_val = sum(item["estimated_value_paise"] for item in basket)
        group_ids = [item["staple_group_id"] for item in basket]

        conn.execute(
            """
            INSERT INTO due_events (
                household_id, due_cycle_id, groups_json, basket_json, predicted_date,
                estimated_value_paise, confidence, arm, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
            """,
            (
                hh_id,
                due_cycle_id,
                json.dumps(group_ids),
                json.dumps(basket),
                earliest_pred,
                est_val,
                top_conf,
                arm,
                now_iso,
            ),
        )
        due_created += 1

    return {
        "predictions_written": predictions_written,
        "due_baskets_created": due_created,
        "governance": gov,
    }


def run_model_governance(
    conn: sqlite3.Connection,
    hh_group_history: dict[tuple[int, str], list[tuple[date, int, int]]],
    hh_basket_dates: dict[int, set[date]],
    today: date,
) -> dict[str, Any]:
    """PRD v4.0 §8.10: Compare our model vs naive last-interval baseline on M2 (+-20% of household cycle) and MAE."""
    window_start = today - timedelta(days=90)
    model_hits = 0
    baseline_hits = 0
    model_errs: list[float] = []
    baseline_errs: list[float] = []

    for (hh_id, _sg_id), raw_hist in hh_group_history.items():
        merged = _merge_two_day_purchases(raw_hist)
        if len(merged) < 4:
            continue
        last_dt = merged[-1][0]
        if last_dt < window_start:
            continue
        prev = merged[:-1]
        intervals = [(prev[i + 1][0] - prev[i][0]).days for i in range(len(prev) - 1)]
        if len(intervals) < 2:
            continue
        actual_gap = (merged[-1][0] - prev[-1][0]).days
        if actual_gap <= 0:
            continue

        # Naive baseline: same as last interval
        naive_pred_gap = float(intervals[-1])

        # Our model: median of last <= 5 valid rates applied to last qty
        running_med = statistics.median(intervals)
        valid_rates = [
            intervals[i] / prev[i][1]
            for i in range(len(intervals))
            if prev[i][1] > 0 and intervals[i] <= 2.5 * max(running_med, 7.0)
        ]
        if not valid_rates:
            model_pred_gap = naive_pred_gap
        else:
            d_hat = statistics.median(valid_rates[-5:])
            model_pred_gap = max(3.0, prev[-1][1] * d_hat)

        hh_cycle = statistics.median(intervals)
        tol = max(2.0, 0.20 * hh_cycle)

        err_model = abs(actual_gap - model_pred_gap)
        err_base = abs(actual_gap - naive_pred_gap)
        model_errs.append(err_model)
        baseline_errs.append(err_base)
        if err_model <= tol:
            model_hits += 1
        if err_base <= tol:
            baseline_hits += 1

    n = len(model_errs)
    if n == 0:
        res = {
            "sample_size": 0,
            "model_hit_rate_pct": 0.0,
            "baseline_hit_rate_pct": 0.0,
            "model_mae_days": 0.0,
            "baseline_mae_days": 0.0,
            "active_mode": "baseline_fallback",
        }
    else:
        m_hit = round(100.0 * model_hits / n, 1)
        b_hit = round(100.0 * baseline_hits / n, 1)
        m_mae = round(statistics.mean(model_errs), 2)
        b_mae = round(statistics.mean(baseline_errs), 2)
        active_mode = "median_ration" if m_hit >= b_hit else "baseline_fallback"
        res = {
            "sample_size": n,
            "model_hit_rate_pct": m_hit,
            "baseline_hit_rate_pct": b_hit,
            "model_mae_days": m_mae,
            "baseline_mae_days": b_mae,
            "active_mode": active_mode,
        }

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    conn.execute(
        """
        INSERT INTO model_governance_runs (
            run_at, window_days, sample_size, model_hit_rate_pct, baseline_hit_rate_pct,
            model_mae_days, baseline_mae_days, active_mode
        ) VALUES (?, 90, ?, ?, ?, ?, ?, ?)
        """,
        (
            now_iso,
            res["sample_size"],
            res["model_hit_rate_pct"],
            res["baseline_hit_rate_pct"],
            res["model_mae_days"],
            res["baseline_mae_days"],
            res["active_mode"],
        ),
    )
    return res


def get_lift_metrics(conn: sqlite3.Connection) -> dict[str, Any]:
    """PRD v4.0 §5.3 & §8.7: Holdout Lift, 95% CI, and Incremental Retained Revenue (INR/mo)."""
    store = conn.execute("SELECT holdout_pct FROM store WHERE id = 1").fetchone()
    rows = conn.execute(
        "SELECT arm, outcome, estimated_value_paise, predicted_date FROM due_events WHERE outcome IS NOT NULL"
    ).fetchall()

    treat = [r for r in rows if r["arm"] == "treatment"]
    hold = [r for r in rows if r["arm"] == "holdout"]
    n_t = len(treat)
    n_h = len(hold)
    k_t = sum(1 for r in treat if r["outcome"] == "bought")
    k_h = sum(1 for r in hold if r["outcome"] == "bought")

    p_t = (k_t / n_t) if n_t > 0 else 0.0
    p_h = (k_h / n_h) if n_h > 0 else 0.0
    lift = p_t - p_h

    if n_t > 0 and n_h > 0:
        se = math.sqrt((p_t * (1 - p_t)) / n_t + (p_h * (1 - p_h)) / n_h)
        ci_low_pp = round((lift - 1.96 * se) * 100.0, 1)
        ci_high_pp = round((lift + 1.96 * se) * 100.0, 1)
    else:
        ci_low_pp = 0.0
        ci_high_pp = 0.0

    # Average staple basket value and monthly due volume over last 60 days
    all_due_60 = conn.execute(
        "SELECT estimated_value_paise FROM due_events WHERE date(predicted_date) >= date('now', '-60 days')"
    ).fetchall()
    n_due_monthly = round(len(all_due_60) / 2.0, 1) if all_due_60 else float(n_t + n_h)
    avg_basket_paise = (
        round(sum(r["estimated_value_paise"] for r in all_due_60) / len(all_due_60))
        if all_due_60
        else 35000
    )
    irr_monthly_paise = round(max(0.0, lift) * n_due_monthly * avg_basket_paise)

    gov_row = conn.execute("SELECT * FROM model_governance_runs ORDER BY id DESC LIMIT 1").fetchone()

    return {
        "holdout_pct": int(store["holdout_pct"]),
        "n_treatment": n_t,
        "k_treatment": k_t,
        "n_holdout": n_h,
        "k_holdout": k_h,
        "p_treatment_pct": round(p_t * 100.0, 1),
        "p_holdout_pct": round(p_h * 100.0, 1),
        "lift_pp": round(lift * 100.0, 1),
        "ci95_low_pp": ci_low_pp,
        "ci95_high_pp": ci_high_pp,
        "statistically_significant": n_h >= 20 and ci_low_pp > 0,
        "has_sufficient_data": n_h >= 20,
        "prd_gold_holdout_target": 100,
        "n_due_monthly": n_due_monthly,
        "avg_basket_paise": avg_basket_paise,
        "irr_monthly_paise": irr_monthly_paise,
        "governance": dict(gov_row) if gov_row else None,
    }


def get_leakage_winback(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT
            h.id AS household_id, h.name, h.lang, h.status AS household_status,
            hp.phone AS primary_phone,
            p.staple_group_id, sg.canonical_name, sg.hindi_name, sg.base_unit,
            p.predicted_date, p.last_purchase_date, p.cycle_days, p.last_qty_bu, p.confidence
        FROM predictions p
        JOIN households h ON h.id = p.household_id
        JOIN staple_groups sg ON sg.id = p.staple_group_id
        LEFT JOIN household_phones hp ON hp.household_id = h.id AND hp.is_primary = 1
        WHERE p.status = 'possible_leakage'
          AND h.status = 'active'
        ORDER BY p.predicted_date ASC
        """
    ).fetchall()

    by_hh: dict[int, dict[str, Any]] = {}
    for r in rows:
        hh_id = r["household_id"]
        entry = by_hh.setdefault(
            hh_id,
            {
                "household_id": hh_id,
                "name": r["name"],
                "lang": r["lang"],
                "primary_phone": r["primary_phone"],
                "leaking_items": [],
            },
        )
        entry["leaking_items"].append(
            {
                "staple_group_id": r["staple_group_id"],
                "canonical_name": r["canonical_name"],
                "hindi_name": r["hindi_name"],
                "predicted_date": r["predicted_date"],
                "last_purchase_date": r["last_purchase_date"],
                "cycle_days": r["cycle_days"],
                "last_qty_bu": r["last_qty_bu"],
                "base_unit": r["base_unit"],
            }
        )
    # Sort households with >=2 leaking items first per PRD v4.0 §8.8
    out = list(by_hh.values())
    out.sort(key=lambda x: (-len(x["leaking_items"]), x["name"]))
    return out
