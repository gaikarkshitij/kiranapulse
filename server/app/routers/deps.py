from __future__ import annotations

import sqlite3
from typing import Iterator

from fastapi import Depends, Header, HTTPException

from ..db import get_connection, get_tenant_db_path
from ..services.firebase_auth import FirebaseAuthError, verify_firebase_id_token


def _extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1].strip() or None


def require_firebase_user(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> dict:
    token = _extract_bearer_token(authorization)
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Sign in with Google to access or manage your Kirana store account.",
        )
    try:
        return verify_firebase_id_token(token)
    except FirebaseAuthError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc


def get_db(
    x_store_id: str | None = Header(default=None, alias="X-Store-Id"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> Iterator[sqlite3.Connection]:
    store_id = (x_store_id or "").strip().lower()
    if not store_id or store_id == "demo":
        conn = get_connection()
    else:
        firebase_user = require_firebase_user(authorization)
        try:
            tenant_db_path = get_tenant_db_path(firebase_user["uid"], store_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not tenant_db_path.exists():
            raise HTTPException(
                status_code=404,
                detail="Store workspace needs sync.",
                headers={"X-Tenant-Needs-Sync": "1"},
            )
        conn = get_connection(tenant_db_path)

    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def get_current_user(
    x_user_id: int | None = Header(default=1, alias="X-User-Id"),
    conn: sqlite3.Connection = Depends(get_db),
) -> dict:
    uid = x_user_id or 1
    user = conn.execute("SELECT id, name, role, active FROM users WHERE id = ?", (uid,)).fetchone()
    if not user or not user["active"]:
        raise HTTPException(status_code=401, detail="Invalid or inactive user session.")
    return dict(user)


def require_owner(user: dict = Depends(get_current_user)) -> dict:
    if user["role"] != "owner":
        raise HTTPException(
            status_code=403,
            detail="Owner PIN required for this operation (Helper role restricted to counter billing).",
        )
    return user
