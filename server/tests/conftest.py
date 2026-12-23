from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

SERVER_ROOT = Path(__file__).resolve().parent.parent
if str(SERVER_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVER_ROOT))


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch):
    data_dir = tmp_path / "data"
    db_path = data_dir / "test_kiranapulse.db"
    model_dir = data_dir / "models"
    monkeypatch.setenv("KIRANAPULSE_DATA_DIR", str(data_dir))
    monkeypatch.setenv("KIRANAPULSE_DB_PATH", str(db_path))
    monkeypatch.setenv("KIRANAPULSE_MODEL_DIR", str(model_dir))

    # Reload config & db paths cleanly
    import importlib
    from app import config, db, seed
    from app.services import backup

    importlib.reload(config)
    importlib.reload(db)
    importlib.reload(backup)
    importlib.reload(seed)

    db.init_db(db_path)
    with db.db_session(db_path) as conn:
        seed.seed_if_empty(conn)
    return db_path


@pytest.fixture()
def client(isolated_env: Path):
    import importlib
    from app import main
    importlib.reload(main)
    with TestClient(main.app) as c:
        yield c
