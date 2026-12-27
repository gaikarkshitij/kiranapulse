from __future__ import annotations

import sys

try:
    import sqlite3 as _stdlib_sqlite3  # noqa: F401
except ImportError:
    import pysqlite3  # type: ignore[import-not-found]

    sys.modules["sqlite3"] = pysqlite3
