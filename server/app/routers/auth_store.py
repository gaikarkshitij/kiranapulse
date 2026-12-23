from __future__ import annotations

import json
import platform
import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from ..config import APP_VERSION, BACKUP_DIR, STATUTORY_PACK_VERSION
from ..models import BackupCreateRequest, BackupRestoreRequest, PinAuthRequest, RecoveryVerifyRequest, StoreUpdateRequest
from ..seed import reset_and_seed
from ..services import backup, billing
from .deps import get_current_user, get_db, require_owner

router = APIRouter(prefix="/api/v1", tags=["store-auth"])


@router.get("/health")
def health(conn: sqlite3.Connection = Depends(get_db)):
    store = conn.execute("SELECT name, tax_mode, onboarding_completed FROM store WHERE id = 1").fetchone()
    return {
        "status": "ok",
        "version": APP_VERSION,
        "statutory_pack": STATUTORY_PACK_VERSION,
        "store_name": store["name"] if store else "",
        "tax_mode": store["tax_mode"] if store else "regular",
        "onboarding_completed": bool(store["onboarding_completed"]) if store else False,
    }


@router.post("/auth/pin")
def auth_with_pin(req: PinAuthRequest, conn: sqlite3.Connection = Depends(get_db)):
    users = conn.execute("SELECT id, name, role, pin_hash FROM users WHERE active = 1").fetchall()
    for u in users:
        if billing.verify_pin_hash(req.pin, u["pin_hash"]):
            return {"user": {"id": u["id"], "name": u["name"], "role": u["role"]}}
    raise HTTPException(status_code=401, detail="Invalid PIN. (Demo defaults: Owner 1234, Helper 0000)")


@router.get("/users")
def list_users(conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute("SELECT id, name, role, active FROM users ORDER BY id ASC").fetchall()
    return {"users": [dict(r) for r in rows]}


@router.get("/store")
def get_store(conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(get_current_user)):
    store = dict(conn.execute("SELECT * FROM store WHERE id = 1").fetchone())
    store.pop("recovery_key_hash", None)
    store.pop("store_salt", None)
    licence = dict(conn.execute("SELECT * FROM licence WHERE id = 1").fetchone())
    return {"store": store, "licence": licence, "active_user": user}


@router.patch("/store")
def update_store(req: StoreUpdateRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    updates = req.model_dump(exclude_none=True)
    if not updates:
        return get_store(conn, user)

    bool_cols = {"delivery_enabled", "quiet_override_for_demo", "onboarding_completed"}
    sets = []
    vals = []
    for k, v in updates.items():
        sets.append(f"{k} = ?")
        vals.append((1 if v else 0) if k in bool_cols else v)
    vals.append(1)
    conn.execute(f"UPDATE store SET {', '.join(sets)} WHERE id = ?", vals)
    conn.execute(
        "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('store', '1', 'update', ?, ?, ?)",
        (json.dumps(updates), datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), user["id"]),
    )
    return get_store(conn, user)


@router.post("/onboarding/recovery-key/generate")
def gen_recovery_key(conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    key = backup.generate_recovery_key()
    salt = conn.execute("SELECT store_salt FROM store WHERE id = 1").fetchone()["store_salt"]
    hashed = backup.hash_recovery_key(key, salt)
    conn.execute("UPDATE store SET recovery_key_hash = ?, recovery_key_verified = 0 WHERE id = 1", (hashed,))
    return {"recovery_key": key, "verified": False}


@router.post("/onboarding/recovery-key/verify")
def verify_recovery_key(req: RecoveryVerifyRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    row = conn.execute("SELECT store_salt, recovery_key_hash FROM store WHERE id = 1").fetchone()
    if not row["recovery_key_hash"]:
        raise HTTPException(status_code=400, detail="Generate a recovery key first.")
    calc = backup.hash_recovery_key(req.recovery_key, row["store_salt"])
    if calc != row["recovery_key_hash"]:
        raise HTTPException(status_code=400, detail="Recovery key does not match. Check characters and dashes.")
    conn.execute(
        "UPDATE store SET recovery_key_verified = 1, encryption_passphrase_hint = COALESCE(?, encryption_passphrase_hint) WHERE id = 1",
        (req.passphrase_hint,),
    )
    return {"verified": True}


@router.get("/system/preflight")
def preflight_check():
    return {
        "os": platform.system(),
        "release": platform.release(),
        "arch": platform.machine(),
        "python_version": platform.python_version(),
        "webview2_win10_note": "On Windows, requires Windows 10 22H2 (WebView2 supported through Oct 2028) or Windows 11 64-bit.",
        "status": "supported",
    }


@router.get("/backups")
def get_backups(conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    store = conn.execute("SELECT last_backup_at FROM store WHERE id = 1").fetchone()
    return {"last_backup_at": store["last_backup_at"], "files": backup.list_backups()}


@router.post("/backups/snapshot")
def take_snapshot(conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    return backup.create_snapshot(conn)


@router.post("/backups/encrypted")
def take_encrypted_backup(req: BackupCreateRequest, conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    return backup.create_encrypted_backup(conn, req.passphrase, req.recovery_key)


@router.get("/backups/download/{filename}")
def download_encrypted_backup(filename: str, user: dict = Depends(require_owner)):
    from pathlib import Path
    target = BACKUP_DIR / Path(filename).name
    if not target.exists():
        raise HTTPException(status_code=404, detail="Backup file not found.")
    return FileResponse(path=str(target), filename=target.name, media_type="application/octet-stream")


@router.post("/backups/restore")
def restore_backup(req: BackupRestoreRequest, user: dict = Depends(require_owner)):
    try:
        return backup.restore_encrypted_backup(req.filename, req.passphrase, req.recovery_key)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/demo/reset")
def reset_demo_data(conn: sqlite3.Connection = Depends(get_db), user: dict = Depends(require_owner)):
    reset_and_seed(conn)
    return {"reset": True}
