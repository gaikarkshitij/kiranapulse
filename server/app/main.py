from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .config import APP_VERSION, WEB_DIST_DIR, ensure_directories
from .db import db_session, init_db
from .routers import ai, auth_store, billing, catalog, households, imports, voxpayment, replenishment, reports
from .seed import seed_if_empty


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_directories()
    init_db()
    with db_session() as conn:
        seed_if_empty(conn)
    yield


app = FastAPI(
    title="KiranaPulse Local API",
    version=APP_VERSION,
    description="Local-first kirana POS, accounting, DPDP compliance, replenishment holdout lab, and Gemma 4 E2B AI server.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_store.router)
app.include_router(catalog.router)
app.include_router(billing.router)
app.include_router(households.router)
app.include_router(imports.router)
app.include_router(voxpayment.router)
app.include_router(replenishment.router)
app.include_router(reports.router)
app.include_router(ai.router)

if WEB_DIST_DIR.exists() and (WEB_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(WEB_DIST_DIR / "assets")), name="web-assets")


NO_CACHE_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
    "Expires": "0",
}


@app.api_route("/{full_path:path}", methods=["GET", "HEAD"])
async def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found.")
    if WEB_DIST_DIR.exists():
        candidate = WEB_DIST_DIR / full_path
        if full_path and candidate.is_file():
            headers = NO_CACHE_HEADERS if candidate.name == "index.html" else None
            return FileResponse(str(candidate), headers=headers)
        index_html = WEB_DIST_DIR / "index.html"
        if index_html.exists():
            return FileResponse(str(index_html), headers=NO_CACHE_HEADERS)
    return {
        "app": "KiranaPulse",
        "version": APP_VERSION,
        "message": "Backend is running. Build frontend (`cd web && npm run build`) or run Vite dev server (`npm run dev`).",
    }
