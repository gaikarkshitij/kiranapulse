from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from ..models import VoxPaymentConfigUpdateRequest, VoxPaymentInitRequest
from . import billing

VOXPAYMENT_UAT_BASE = "https://sandbox.voxpayment.in/api"
VOXPAYMENT_LIVE_BASE = "https://api.voxpayment.in"
SANDBOX_DEFAULT_SALT = "kp-sandbox-salt-key-voxpayment-offline-v1"


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def compute_x_verify(base64_payload: str, api_path: str, salt_key: str, salt_index: int = 1) -> str:
    """
    VoxPayment Offline Partner API X-VERIFY header:
      SHA256(base64_payload + api_path + salt_key) + "###" + salt_index
    For GET status calls, base64_payload is "".
    """
    raw = f"{base64_payload}{api_path}{salt_key}".encode("utf-8")
    digest = hashlib.sha256(raw).hexdigest()
    return f"{digest}###{int(salt_index)}"


def compute_callback_x_verify(base64_response: str, salt_key: str, salt_index: int = 1) -> str:
    """VoxPayment S2S Callback X-VERIFY: SHA256(base64_response + salt_key) + '###' + salt_index."""
    raw = f"{base64_response}{salt_key}".encode("utf-8")
    return f"{hashlib.sha256(raw).hexdigest()}###{int(salt_index)}"


def verify_callback_x_verify(base64_response: str, x_verify_header: str, salt_key: str) -> bool:
    if not x_verify_header or "###" not in x_verify_header or not salt_key:
        return False
    digest_in, idx_str = x_verify_header.strip().split("###", 1)
    if not idx_str.isdigit():
        return False
    expected = hashlib.sha256(f"{base64_response}{salt_key}".encode("utf-8")).hexdigest()
    return hmac.compare_digest(digest_in.lower(), expected.lower())


def _mask_secret(secret: str) -> str:
    s = (secret or "").strip()
    if not s:
        return ""
    if len(s) <= 4:
        return "••••"
    return f"••••••{s[-4:]}"


def _ensure_config_row(conn: sqlite3.Connection) -> dict[str, Any]:
    conn.execute("INSERT OR IGNORE INTO voxpayment_config (id) VALUES (1)")
    return dict(conn.execute("SELECT * FROM voxpayment_config WHERE id = 1").fetchone())


def get_public_voxpayment_config(conn: sqlite3.Connection) -> dict[str, Any]:
    cfg = _ensure_config_row(conn)
    salt_raw = cfg.pop("salt_key", "") or ""
    store = conn.execute("SELECT name, upi_vpa FROM store WHERE id = 1").fetchone()
    cfg["salt_key_configured"] = bool(salt_raw.strip())
    cfg["salt_key_masked"] = _mask_secret(salt_raw)
    cfg["enable_dqr"] = bool(cfg["enable_dqr"])
    cfg["enable_dqr_device"] = bool(cfg["enable_dqr_device"])
    cfg["enable_edc"] = bool(cfg["enable_edc"])
    cfg["enable_paylink"] = bool(cfg["enable_paylink"])
    cfg["enable_static_qr"] = bool(cfg["enable_static_qr"])
    cfg["default_callback_path"] = "/api/v1/payments/voxpayment/callback"
    cfg["effective_merchant_id"] = cfg["merchant_id"] or "MERCHANTUAT"
    cfg["effective_store_id"] = cfg["store_id"] or "KP_STORE_01"
    cfg["effective_terminal_id"] = cfg["terminal_id"] or "KP_DQR_TERM_01"
    cfg["effective_edc_terminal_id"] = cfg["edc_terminal_id"] or "KP_EDC_TERM_01"
    cfg["store_name"] = store["name"] if store else "KiranaPulse Store"
    cfg["store_upi_vpa"] = store["upi_vpa"] if store else ""
    return cfg


def update_voxpayment_config(
    conn: sqlite3.Connection,
    req: VoxPaymentConfigUpdateRequest,
    by_user_id: int,
) -> dict[str, Any]:
    _ensure_config_row(conn)
    data = req.model_dump(exclude_none=True)
    updates: dict[str, Any] = {}
    audit_safe: dict[str, Any] = {}
    for k, v in data.items():
        if k == "salt_key":
            # Only overwrite salt_key when user submits a non-empty value (blank keeps existing secret)
            if isinstance(v, str) and v.strip():
                updates["salt_key"] = v.strip()
                audit_safe["salt_key"] = "***updated***"
            continue
        if k.startswith("enable_"):
            updates[k] = 1 if v else 0
            audit_safe[k] = bool(v)
        else:
            cleaned = v.strip() if isinstance(v, str) else v
            updates[k] = cleaned
            audit_safe[k] = cleaned

    now = _now()
    if updates:
        updates["updated_at"] = now
        cols = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE voxpayment_config SET {cols} WHERE id = 1", [*updates.values()])
        conn.execute(
            "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('voxpayment_config', '1', 'update', ?, ?, ?)",
            (json.dumps(audit_safe), now, by_user_id),
        )
    return get_public_voxpayment_config(conn)


def _new_txn_id(prefix: str = "KPP") -> str:
    ts = datetime.now(timezone.utc).strftime("%y%m%d%H%M%S")
    rnd = secrets.token_hex(3).upper()
    return f"{prefix}{ts}{rnd}"[:35]


def _encode_b64_json(payload: dict[str, Any]) -> str:
    return base64.b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("ascii")


def _live_base_url(mode: str) -> str:
    return VOXPAYMENT_LIVE_BASE if mode == "voxpayment_live" else VOXPAYMENT_UAT_BASE


def init_voxpayment_payment(
    conn: sqlite3.Connection,
    req: VoxPaymentInitRequest,
    by_user_id: int,
) -> dict[str, Any]:
    """
    Initiate a VoxPayment Offline Partner payment across any of the 5 in-store solutions:
      - DQR: On-screen Dynamic QR (/v3/qr/init)
      - DQR_DEVICE: Push to VoxPayment DQR Standee / SmartPod (/v1/payment/init, solutionType=DQR_DEVICE)
      - EDC: Push to Integrated VoxPayment EDC Card+UPI terminal (/v1/payment/init, solutionType=EDC)
      - PAYLINK: SMS/WhatsApp Payment Link (/v3/paylink/init)
      - STATIC_QR: Pull/link Integrated Static QR standee payment
    Runs in built-in Sandbox Simulator mode unless `voxpayment_uat` or `voxpayment_live` with credentials is active.
    """
    cfg = _ensure_config_row(conn)
    store = dict(conn.execute("SELECT name, upi_vpa FROM store WHERE id = 1").fetchone())

    mode = cfg["mode"]
    is_remote = mode in ("voxpayment_uat", "voxpayment_live") and bool((cfg["merchant_id"] or "").strip()) and bool((cfg["salt_key"] or "").strip())
    env_label = "live" if (is_remote and mode == "voxpayment_live") else ("uat" if is_remote else "sandbox")

    merchant_id = (cfg["merchant_id"] or "").strip() or "MERCHANTUAT"
    salt_key = (cfg["salt_key"] or "").strip() or SANDBOX_DEFAULT_SALT
    salt_index = int(cfg["salt_index"] or 1)
    provider_id = (cfg["provider_id"] or "").strip() or "KIRANAPULSE_POS"
    store_id = (cfg["store_id"] or "").strip() or "KP_STORE_01"
    terminal_id = (
        ((cfg["edc_terminal_id"] or "").strip() or "KP_EDC_TERM_01")
        if req.solution_type == "EDC"
        else ((cfg["terminal_id"] or "").strip() or "KP_DQR_TERM_01")
    )

    txn_id = _new_txn_id("KPP")
    order_id = f"ORD-{txn_id[-10:]}"
    expires_in = int(req.expires_in or cfg["qr_expiry_seconds"] or 300)
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    expires_at = (now_dt + timedelta(seconds=expires_in)).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Build exact VoxPayment Offline Partner API request payload + endpoint path
    if req.solution_type == "DQR":
        api_path = "/v3/qr/init"
        pp_payload: dict[str, Any] = {
            "merchantId": merchant_id,
            "transactionId": txn_id,
            "merchantOrderId": order_id,
            "amount": req.amount_paise,
            "storeId": store_id,
            "terminalId": terminal_id,
            "expiresIn": expires_in,
            "message": req.note[:80],
        }
    elif req.solution_type == "DQR_DEVICE":
        api_path = "/v1/payment/init"
        pp_payload = {
            "merchantId": merchant_id,
            "storeId": store_id,
            "terminalId": terminal_id,
            "merchantTransactionId": txn_id,
            "orderId": order_id,
            "amount": req.amount_paise,
            "solutionType": "DQR_DEVICE",
            "expiresIn": expires_in,
        }
    elif req.solution_type == "EDC":
        api_path = "/v1/payment/init"
        pp_payload = {
            "merchantId": merchant_id,
            "storeId": store_id,
            "terminalId": terminal_id,
            "merchantTransactionId": txn_id,
            "orderId": order_id,
            "amount": req.amount_paise,
            "paymentModes": req.payment_modes or ["CARD", "DQR"],
            "solutionType": "EDC",
            "timeAllowedForHandoverToTerminalSeconds": min(180, expires_in),
            "integrationMappingType": "ONE_TO_ONE",
        }
    elif req.solution_type == "PAYLINK":
        api_path = "/v3/paylink/init"
        clean_mob = "".join(ch for ch in (req.mobile_number or "") if ch.isdigit())[-10:]
        pp_payload = {
            "merchantId": merchant_id,
            "transactionId": txn_id,
            "merchantOrderId": order_id,
            "amount": req.amount_paise,
            "mobileNumber": clean_mob or "9999999999",
            "message": req.note[:80],
            "expiresIn": max(600, expires_in),
            "storeId": store_id,
            "terminalId": terminal_id,
        }
    else:  # STATIC_QR
        api_path = "/v3/qr/static/init"
        pp_payload = {
            "merchantId": merchant_id,
            "storeId": store_id,
            "orderId": order_id,
            "message": req.note[:80],
            "amount": req.amount_paise,
        }

    b64_req = _encode_b64_json(pp_payload)
    x_verify = compute_x_verify(b64_req, api_path, salt_key, salt_index)

    qr_intent = ""
    pay_link = ""
    raw_resp: dict[str, Any] = {}

    if is_remote:
        headers = {
            "Content-Type": "application/json",
            "X-VERIFY": x_verify,
            "X-PROVIDER-ID": provider_id,
        }
        if cfg.get("callback_url"):
            headers["X-CALLBACK-URL"] = cfg["callback_url"]
        url = f"{_live_base_url(mode)}{api_path}"
        try:
            with httpx.Client(timeout=12.0) as client:
                r = client.post(url, json={"request": b64_req}, headers=headers)
                raw_resp = r.json() if r.content else {"http_status": r.status_code}
            if not raw_resp.get("success"):
                raise ValueError(raw_resp.get("message") or f"VoxPayment API error ({raw_resp.get('code', r.status_code)})")
            data = raw_resp.get("data") or {}
            qr_intent = data.get("qrString") or data.get("upiIntent") or data.get("intent") or ""
            pay_link = data.get("payLink") or ""
        except httpx.HTTPError as exc:
            raise ValueError(f"Could not reach VoxPayment {env_label.upper()} API: {exc}") from exc
    else:
        # Built-in VoxPayment Offline Partner Simulator (exact API response shape)
        vpa = store.get("upi_vpa") or f"{merchant_id.lower()}@ybl"
        if req.solution_type in ("DQR", "DQR_DEVICE", "STATIC_QR"):
            qr_intent = billing.build_upi_uri(
                vpa,
                store.get("name") or "KiranaPulse Store",
                req.amount_paise,
                f"VoxPayment {order_id}",
                tr_ref=txn_id,
                mc="5411",
            )
        if req.solution_type == "PAYLINK":
            qr_intent = billing.build_upi_uri(
                vpa,
                store.get("name") or "KiranaPulse Store",
                req.amount_paise,
                req.note[:40],
                tr_ref=txn_id,
                mc="5411",
            )
            pay_link = f"https://voxpay.in/sandbox/{txn_id[-8:].lower()}"
        raw_resp = {
            "success": True,
            "code": "SUCCESS",
            "message": f"VoxPayment Sandbox {req.solution_type} initiated",
            "api_path": api_path,
            "x_verify_preview": x_verify[:18] + "…###" + str(salt_index),
            "data": {
                "merchantId": merchant_id,
                "transactionId": txn_id,
                "merchantOrderId": order_id,
                "amount": req.amount_paise,
                "terminalId": terminal_id,
                "storeId": store_id,
                "qrString": qr_intent,
                "payLink": pay_link,
            },
        }

    conn.execute(
        """
        INSERT INTO voxpayment_transactions (
            transaction_id, merchant_order_id, bill_id, household_id, solution_type,
            amount_paise, status, qr_intent, pay_link, mobile_number,
            terminal_id, store_id, expires_at, environment, raw_response_json,
            created_at, updated_at, by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, 'PAYMENT_PENDING', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            txn_id,
            order_id,
            req.bill_id,
            req.household_id,
            req.solution_type,
            req.amount_paise,
            qr_intent,
            pay_link,
            req.mobile_number or "",
            terminal_id,
            store_id,
            expires_at,
            env_label,
            json.dumps(raw_resp),
            now_iso,
            now_iso,
            by_user_id,
        ),
    )

    out = get_voxpayment_transaction(conn, txn_id)
    if qr_intent:
        out["qr_svg"] = billing.build_upi_qr_svg(qr_intent)
    return out


def get_voxpayment_transaction(conn: sqlite3.Connection, transaction_id: str) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM voxpayment_transactions WHERE transaction_id = ?", (transaction_id,)).fetchone()
    if not row:
        raise ValueError(f"VoxPayment transaction {transaction_id} not found.")
    item = dict(row)
    try:
        item["raw_response"] = json.loads(item.pop("raw_response_json", "{}") or "{}")
    except Exception:
        item["raw_response"] = {}
    return item


def check_voxpayment_status(conn: sqlite3.Connection, transaction_id: str) -> dict[str, Any]:
    txn = get_voxpayment_transaction(conn, transaction_id)
    if txn["status"] != "PAYMENT_PENDING":
        return txn

    # Auto-expire pending transactions past expires_at
    if txn.get("expires_at"):
        exp_dt = datetime.fromisoformat(txn["expires_at"].replace("Z", "+00:00"))
        if datetime.now(timezone.utc) > exp_dt:
            now = _now()
            conn.execute(
                "UPDATE voxpayment_transactions SET status = 'REQUEST_EXPIRED', updated_at = ? WHERE transaction_id = ?",
                (now, transaction_id),
            )
            return get_voxpayment_transaction(conn, transaction_id)

    cfg = _ensure_config_row(conn)
    if txn["environment"] in ("uat", "live") and cfg["merchant_id"] and cfg["salt_key"]:
        merchant_id = cfg["merchant_id"].strip()
        api_path = f"/v3/transaction/{merchant_id}/{transaction_id}/status"
        x_verify = compute_x_verify("", api_path, cfg["salt_key"].strip(), int(cfg["salt_index"] or 1))
        url = f"{_live_base_url(cfg['mode'])}{api_path}"
        headers = {"X-VERIFY": x_verify, "X-PROVIDER-ID": cfg["provider_id"] or "KIRANAPULSE_POS"}
        try:
            with httpx.Client(timeout=10.0) as client:
                r = client.get(url, headers=headers)
                payload = r.json() if r.content else {}
            code = str(payload.get("code") or "")
            data = payload.get("data") or {}
            if code in ("PAYMENT_SUCCESS", "PAYMENT_FAILED", "PAYMENT_ERROR", "REQUEST_EXPIRED"):
                mapped = "PAYMENT_FAILED" if code == "PAYMENT_ERROR" else code
                _apply_voxpayment_status_update(
                    conn,
                    transaction_id=transaction_id,
                    status=mapped,
                    provider_ref=str(data.get("providerReferenceId") or ""),
                    utr=str(data.get("utr") or data.get("providerReferenceId") or ""),
                    instrument=str((data.get("paymentModes") or [{}])[0].get("mode") or "UPI"),
                    raw_payload=payload,
                )
        except Exception:
            pass
    return get_voxpayment_transaction(conn, transaction_id)


def _apply_voxpayment_status_update(
    conn: sqlite3.Connection,
    *,
    transaction_id: str,
    status: str,
    provider_ref: str,
    utr: str,
    instrument: str,
    raw_payload: dict[str, Any],
) -> dict[str, Any]:
    now = _now()
    conn.execute(
        """
        UPDATE voxpayment_transactions
        SET status = ?,
            provider_reference_id = CASE WHEN ? != '' THEN ? ELSE provider_reference_id END,
            utr = CASE WHEN ? != '' THEN ? ELSE utr END,
            payment_instrument = CASE WHEN ? != '' THEN ? ELSE payment_instrument END,
            raw_response_json = ?,
            updated_at = ?
        WHERE transaction_id = ?
        """,
        (status, provider_ref, provider_ref, utr, utr, instrument, instrument, json.dumps(raw_payload), now, transaction_id),
    )
    txn = get_voxpayment_transaction(conn, transaction_id)
    # If already linked to a bill and payment succeeded, auto-reconcile the bill's UPI payment!
    if status == "PAYMENT_SUCCESS" and txn.get("bill_id"):
        conn.execute(
            """
            UPDATE payments
            SET utr = CASE WHEN ? != '' THEN ? ELSE utr END,
                upi_ref = ?,
                reconciled = 1,
                reconciled_at = ?,
                reconciled_note = ?
            WHERE bill_id = ? AND mode = 'upi'
            """,
            (utr, utr, transaction_id, now, f"VoxPayment S2S verified ({txn['solution_type']})", txn["bill_id"]),
        )
    return txn


def process_s2s_callback(
    conn: sqlite3.Connection,
    base64_response: str,
    x_verify_header: str,
) -> dict[str, Any]:
    """Verify VoxPayment Base64 S2S callback checksum (X-VERIFY) and update transaction status."""
    cfg = _ensure_config_row(conn)
    salt_key = (cfg["salt_key"] or "").strip() or SANDBOX_DEFAULT_SALT
    if not verify_callback_x_verify(base64_response, x_verify_header, salt_key):
        raise PermissionError("Invalid VoxPayment X-VERIFY callback signature.")
    try:
        decoded = json.loads(base64.b64decode(base64_response).decode("utf-8"))
    except Exception as exc:
        raise ValueError("Malformed Base64 callback payload.") from exc

    code = str(decoded.get("code") or "")
    data = decoded.get("data") or {}
    txn_id = str(data.get("transactionId") or data.get("merchantTransactionId") or "")
    if not txn_id:
        raise ValueError("Missing transactionId in callback payload.")
    mapped_status = (
        "PAYMENT_SUCCESS"
        if code == "PAYMENT_SUCCESS"
        else ("REQUEST_EXPIRED" if code == "REQUEST_EXPIRED" else "PAYMENT_FAILED")
    )
    provider_ref = str(data.get("providerReferenceId") or "")
    utr = str(data.get("utr") or provider_ref)
    instrument = str(data.get("paymentInstrument") or "UPI")
    return _apply_voxpayment_status_update(
        conn,
        transaction_id=txn_id,
        status=mapped_status,
        provider_ref=provider_ref,
        utr=utr,
        instrument=instrument,
        raw_payload=decoded,
    )


def simulate_sandbox_callback(
    conn: sqlite3.Connection,
    transaction_id: str,
    outcome: str,
    instrument: str,
) -> dict[str, Any]:
    """
    Exercise the REAL Base64 + SHA-256 X-VERIFY S2S callback pipeline for Sandbox testing
    so KiranaPulse demo users can experience instant auto-confirmation end-to-end.
    """
    txn = get_voxpayment_transaction(conn, transaction_id)
    if txn["environment"] != "sandbox":
        raise PermissionError("Simulation is only allowed on Sandbox transactions.")
    cfg = _ensure_config_row(conn)
    salt_key = (cfg["salt_key"] or "").strip() or SANDBOX_DEFAULT_SALT
    salt_index = int(cfg["salt_index"] or 1)

    utr = f"6361{secrets.randbelow(89999999) + 10000000}" if outcome == "PAYMENT_SUCCESS" else ""
    provider_ref = f"T{datetime.now(timezone.utc).strftime('%y%m%d%H%M%S')}{secrets.randbelow(9999):04d}" if outcome == "PAYMENT_SUCCESS" else ""
    cb_payload = {
        "success": outcome == "PAYMENT_SUCCESS",
        "code": outcome,
        "message": "Simulated VoxPayment Offline S2S callback",
        "data": {
            "merchantId": cfg["merchant_id"] or "MERCHANTUAT",
            "transactionId": transaction_id,
            "amount": txn["amount_paise"],
            "providerReferenceId": provider_ref,
            "utr": utr,
            "paymentInstrument": instrument,
            "solutionType": txn["solution_type"],
        },
    }
    b64 = _encode_b64_json(cb_payload)
    sig = compute_callback_x_verify(b64, salt_key, salt_index)
    return process_s2s_callback(conn, b64, sig)


def cancel_voxpayment_transaction(conn: sqlite3.Connection, transaction_id: str) -> dict[str, Any]:
    txn = get_voxpayment_transaction(conn, transaction_id)
    if txn["status"] != "PAYMENT_PENDING":
        return txn
    now = _now()
    conn.execute(
        "UPDATE voxpayment_transactions SET status = 'CANCELLED', updated_at = ? WHERE transaction_id = ?",
        (now, transaction_id),
    )
    return get_voxpayment_transaction(conn, transaction_id)


def refund_voxpayment_transaction(
    conn: sqlite3.Connection,
    transaction_id: str,
    amount_paise: int | None,
    reason: str,
    by_user_id: int,
) -> dict[str, Any]:
    txn = get_voxpayment_transaction(conn, transaction_id)
    if txn["status"] != "PAYMENT_SUCCESS":
        raise ValueError("Only successful VoxPayment transactions can be refunded.")
    refund_amt = int(amount_paise or txn["amount_paise"])
    if refund_amt > int(txn["amount_paise"]):
        raise ValueError("Refund amount cannot exceed original transaction amount.")

    now = _now()
    refund_txn_id = _new_txn_id("KPR")
    cfg = _ensure_config_row(conn)
    if txn["environment"] in ("uat", "live") and cfg["merchant_id"] and cfg["salt_key"]:
        api_path = "/v3/credit/backToSource"
        pp_payload = {
            "merchantId": cfg["merchant_id"].strip(),
            "transactionId": refund_txn_id,
            "originalTransactionId": transaction_id,
            "amount": refund_amt,
            "message": reason[:80],
        }
        b64 = _encode_b64_json(pp_payload)
        x_verify = compute_x_verify(b64, api_path, cfg["salt_key"].strip(), int(cfg["salt_index"] or 1))
        url = f"{_live_base_url(cfg['mode'])}{api_path}"
        with httpx.Client(timeout=12.0) as client:
            r = client.post(
                url,
                json={"request": b64},
                headers={"Content-Type": "application/json", "X-VERIFY": x_verify, "X-PROVIDER-ID": cfg["provider_id"] or "KIRANAPULSE_POS"},
            )
            resp_json = r.json() if r.content else {}
        if not resp_json.get("success"):
            raise ValueError(resp_json.get("message") or "VoxPayment refund API failed.")

    conn.execute(
        "UPDATE voxpayment_transactions SET status = 'REFUNDED', updated_at = ? WHERE transaction_id = ?",
        (now, transaction_id),
    )
    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('voxpayment_txn', ?, 'refund', ?, ?, ?)",
        (transaction_id, json.dumps({"refund_txn_id": refund_txn_id, "amount_paise": refund_amt, "reason": reason}), now, by_user_id),
    )
    out = get_voxpayment_transaction(conn, transaction_id)
    out["refund_transaction_id"] = refund_txn_id
    out["refunded_amount_paise"] = refund_amt
    return out


def tag_static_qr_to_bill(
    conn: sqlite3.Connection,
    transaction_id: str,
    bill_id: int,
    by_user_id: int,
) -> dict[str, Any]:
    """Integrated Static QR Metadata tagging: link an incoming Static QR payment to a KiranaPulse bill."""
    txn = get_voxpayment_transaction(conn, transaction_id)
    bill = conn.execute("SELECT id, bill_no FROM bills WHERE id = ?", (bill_id,)).fetchone()
    if not bill:
        raise ValueError(f"Bill #{bill_id} not found.")
    now = _now()
    conn.execute(
        "UPDATE voxpayment_transactions SET bill_id = ?, updated_at = ? WHERE transaction_id = ?",
        (bill_id, now, transaction_id),
    )
    if txn["status"] == "PAYMENT_SUCCESS":
        conn.execute(
            """
            UPDATE payments
            SET upi_ref = ?, utr = CASE WHEN ? != '' THEN ? ELSE utr END,
                reconciled = 1, reconciled_at = ?, reconciled_note = 'VoxPayment Static QR tagged'
            WHERE bill_id = ? AND mode = 'upi'
            """,
            (transaction_id, txn["utr"], txn["utr"], now, bill_id),
        )
    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('voxpayment_txn', ?, 'tag_bill', ?, ?, ?)",
        (transaction_id, json.dumps({"bill_id": bill_id, "bill_no": bill["bill_no"]}), now, by_user_id),
    )
    return get_voxpayment_transaction(conn, transaction_id)


def list_voxpayment_transactions(conn: sqlite3.Connection, limit: int = 50) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT t.*, b.bill_no
        FROM voxpayment_transactions t
        LEFT JOIN bills b ON b.id = t.bill_id
        ORDER BY t.id DESC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        item.pop("raw_response_json", None)
        out.append(item)
    return out
