from __future__ import annotations

import base64
import hashlib
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

from ..config import BACKUP_DIR, DB_PATH, SNAPSHOT_DIR, ensure_directories

MAGIC_HEADER = b"KPENC1"  # 6 bytes + 16B salt + 12B nonce + ciphertext


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def generate_recovery_key() -> str:
    # Format: KP-XXXX-XXXX-XXXX
    parts = [secrets.token_hex(2).upper() for _ in range(3)]
    return f"KP-{parts[0]}-{parts[1]}-{parts[2]}"


def hash_recovery_key(recovery_key: str, store_salt: str) -> str:
    clean = recovery_key.strip().upper()
    return hashlib.pbkdf2_hmac("sha256", clean.encode("utf-8"), store_salt.encode("utf-8"), 60000).hex()


def _derive_aes_key(passphrase: str, recovery_key: str, kdf_salt: bytes) -> bytes:
    combined = f"{passphrase}::{recovery_key.strip().upper()}".encode("utf-8")
    kdf = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=kdf_salt, iterations=100000)
    return kdf.derive(combined)


def create_snapshot(conn: sqlite3.Connection, db_path: Path | None = None) -> dict[str, Any]:
    ensure_directories()
    conn.commit()
    ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    snap_path = SNAPSHOT_DIR / f"kiranapulse-snap-{ts}.db"

    dst = sqlite3.connect(str(snap_path))
    try:
        conn.backup(dst)
    finally:
        dst.close()

    data = snap_path.read_bytes()
    checksum = hashlib.sha256(data).hexdigest()
    now = _now()
    conn.execute(
        "INSERT INTO snapshots (kind, path, size_bytes, checksum, at) VALUES ('snapshot', ?, ?, ?, ?)",
        (str(snap_path), len(data), checksum, now),
    )

    # Keep rolling last 14 snapshots
    existing = sorted(SNAPSHOT_DIR.glob("kiranapulse-snap-*.db"))
    for old in existing[:-14]:
        old.unlink(missing_ok=True)

    return {
        "kind": "snapshot",
        "filename": snap_path.name,
        "path": str(snap_path),
        "size_bytes": len(data),
        "checksum": checksum,
        "at": now,
    }


def create_encrypted_backup(
    conn: sqlite3.Connection,
    passphrase: str,
    recovery_key: str,
) -> dict[str, Any]:
    ensure_directories()
    conn.commit()
    ts = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    temp_db = BACKUP_DIR / f".tmp-{ts}.db"
    enc_path = BACKUP_DIR / f"kiranapulse-backup-{ts}.kpenc"

    dst = sqlite3.connect(str(temp_db))
    try:
        conn.backup(dst)
    finally:
        dst.close()

    plaintext = temp_db.read_bytes()
    temp_db.unlink(missing_ok=True)

    kdf_salt = os.urandom(16)
    nonce = os.urandom(12)
    key = _derive_aes_key(passphrase, recovery_key, kdf_salt)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext, MAGIC_HEADER)

    bundle = MAGIC_HEADER + kdf_salt + nonce + ciphertext
    enc_path.write_bytes(bundle)
    checksum = hashlib.sha256(bundle).hexdigest()
    now = _now()

    conn.execute(
        "INSERT INTO snapshots (kind, path, size_bytes, checksum, at) VALUES ('encrypted_backup', ?, ?, ?, ?)",
        (str(enc_path), len(bundle), checksum, now),
    )
    conn.execute("UPDATE store SET last_backup_at = ? WHERE id = 1", (now,))

    return {
        "kind": "encrypted_backup",
        "filename": enc_path.name,
        "path": str(enc_path),
        "size_bytes": len(bundle),
        "checksum": checksum,
        "at": now,
    }


def verify_and_decrypt_backup(
    filename: str,
    passphrase: str,
    recovery_key: str,
) -> bytes:
    safe_name = Path(filename).name
    enc_path = BACKUP_DIR / safe_name
    if not enc_path.exists():
        raise FileNotFoundError(f"Backup {safe_name} not found.")
    bundle = enc_path.read_bytes()
    if len(bundle) < 34 or bundle[:6] != MAGIC_HEADER:
        raise ValueError("Invalid encrypted backup file format.")

    kdf_salt = bundle[6:22]
    nonce = bundle[22:34]
    ciphertext = bundle[34:]
    key = _derive_aes_key(passphrase, recovery_key, kdf_salt)
    try:
        plaintext = AESGCM(key).decrypt(nonce, ciphertext, MAGIC_HEADER)
    except Exception as exc:
        raise PermissionError("Invalid passphrase or recovery key for this encrypted backup.") from exc
    return plaintext


def restore_encrypted_backup(
    filename: str,
    passphrase: str,
    recovery_key: str,
    target_db_path: Path | None = None,
) -> dict[str, Any]:
    plaintext = verify_and_decrypt_backup(filename, passphrase, recovery_key)
    verify_tmp = BACKUP_DIR / ".restore-verify.db"
    verify_tmp.write_bytes(plaintext)
    try:
        test_conn = sqlite3.connect(str(verify_tmp))
        check = test_conn.execute("PRAGMA integrity_check").fetchone()[0]
        bills_cnt = test_conn.execute("SELECT COUNT(*) FROM bills").fetchone()[0]
        hh_cnt = test_conn.execute("SELECT COUNT(*) FROM households").fetchone()[0]
        test_conn.close()
        if check != "ok":
            raise ValueError(f"SQLite integrity check failed: {check}")
    finally:
        verify_tmp.unlink(missing_ok=True)

    dest = target_db_path or DB_PATH
    dest.write_bytes(plaintext)
    # Remove stale WAL/SHM files before reopening
    for suffix in ("-wal", "-shm"):
        Path(str(dest) + suffix).unlink(missing_ok=True)

    return {
        "restored_from": Path(filename).name,
        "integrity_check": "ok",
        "bills_count": int(bills_cnt),
        "households_count": int(hh_cnt),
        "restored_at": _now(),
    }


def list_backups() -> list[dict[str, Any]]:
    ensure_directories()
    out = []
    for p in sorted(BACKUP_DIR.glob("*.kpenc"), reverse=True):
        out.append({"filename": p.name, "kind": "encrypted_backup", "size_bytes": p.stat().st_size})
    for p in sorted(SNAPSHOT_DIR.glob("*.db"), reverse=True):
        out.append({"filename": p.name, "kind": "snapshot", "size_bytes": p.stat().st_size})
    return out
