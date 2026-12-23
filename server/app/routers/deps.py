from __future__ import annotations

import sqlite3
from typing import Iterator

from fastapi import Depends, Header, HTTPException

from ..db import get_connection


def get_db() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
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
