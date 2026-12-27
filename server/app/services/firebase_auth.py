from __future__ import annotations

import json
import os
from functools import lru_cache
from typing import Any

from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from ..config import FIREBASE_CONFIG_PATH


class FirebaseAuthError(Exception):
    """Raised when a Firebase Auth ID token is missing, invalid, or expired."""


_REQUEST_ADAPTER = google_requests.Request()


@lru_cache(maxsize=1)
def get_firebase_project_id() -> str | None:
    env_pid = os.environ.get("FIREBASE_PROJECT_ID") or os.environ.get("GOOGLE_CLOUD_PROJECT")
    if env_pid:
        return env_pid.strip()
    if FIREBASE_CONFIG_PATH.exists():
        try:
            data = json.loads(FIREBASE_CONFIG_PATH.read_text(encoding="utf-8"))
            pid = str(data.get("projectId") or "").strip()
            if pid:
                return pid
        except Exception:
            return None
    return None


def verify_firebase_id_token(token: str) -> dict[str, Any]:
    """Cryptographically verifies a Firebase Auth ID token against Google's public certs."""
    if not token or not token.strip():
        raise FirebaseAuthError("Missing Firebase ID token.")

    project_id = get_firebase_project_id()
    if not project_id:
        raise FirebaseAuthError("Firebase project ID is not configured on this server.")

    try:
        claims = google_id_token.verify_firebase_token(
            token.strip(),
            _REQUEST_ADAPTER,
            audience=project_id,
        )
    except Exception as exc:
        raise FirebaseAuthError(f"Invalid or expired Firebase ID token: {exc}") from exc

    if not claims or not claims.get("sub"):
        raise FirebaseAuthError("Firebase ID token missing subject (uid).")

    expected_iss = f"https://securetoken.google.com/{project_id}"
    if claims.get("iss") != expected_iss:
        raise FirebaseAuthError("Firebase ID token issuer mismatch.")

    return {
        "uid": str(claims["sub"]),
        "email": str(claims.get("email") or ""),
        "email_verified": bool(claims.get("email_verified", False)),
        "name": str(claims.get("name") or ""),
        "picture": str(claims.get("picture") or ""),
    }
