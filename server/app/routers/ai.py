from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse

from ..config import MODEL_DIR
from ..models import (
    AiClassifySkuRequest,
    AiConfigUpdateRequest,
    AiCraftNudgeRequest,
    AiDownloadRequest,
    AiMunimChatRequest,
    AiParseOrderRequest,
)
from ..services import ai_engine
from .deps import get_db

router = APIRouter(prefix="/api/v1/ai", tags=["ai-gemma4"])


@router.get("/status")
def ai_status(conn: sqlite3.Connection = Depends(get_db)):
    return ai_engine.get_ai_status(conn)


@router.patch("/config")
def update_ai_config(req: AiConfigUpdateRequest, conn: sqlite3.Connection = Depends(get_db)):
    updates = req.model_dump(exclude_none=True)
    mapping = {
        "preferred_model": "ai_preferred_model",
        "preferred_runtime": "ai_preferred_runtime",
        "litert_server_url": "ai_litert_server_url",
        "enable_thinking": "ai_enable_thinking",
    }
    sets = []
    vals = []
    for k, v in updates.items():
        col = mapping[k]
        sets.append(f"{col} = ?")
        vals.append((1 if v else 0) if k == "enable_thinking" else v)
    if sets:
        vals.append(1)
        conn.execute(f"UPDATE store SET {', '.join(sets)} WHERE id = ?", vals)
        conn.commit()
    return ai_engine.get_ai_status(conn)


@router.post("/download")
def download_model(req: AiDownloadRequest):
    try:
        return ai_engine.start_model_download(req.model_id, req.variant)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/download/cancel")
def cancel_download():
    return ai_engine.cancel_model_download()


@router.get("/model-file/{filename}")
async def serve_local_model_file(filename: str, request: Request):
    """Range-capable endpoint so @litert-lm/core in Browser WebGPU can load locally cached .litertlm files offline."""
    safe = Path(filename).name
    target = MODEL_DIR / safe
    if not target.exists() or not safe.endswith(".litertlm"):
        raise HTTPException(status_code=404, detail="Local .litertlm model file not downloaded yet.")

    file_size = target.stat().st_size
    range_header = request.headers.get("range")
    start = 0
    end = file_size - 1
    status_code = 200
    if range_header and range_header.startswith("bytes="):
        parts = range_header.replace("bytes=", "").split("-")
        if parts[0]:
            start = int(parts[0])
        if len(parts) > 1 and parts[1]:
            end = min(file_size - 1, int(parts[1]))
        status_code = 206

    chunk_total = end - start + 1

    def iter_file():
        with open(target, "rb") as fh:
            fh.seek(start)
            remaining = chunk_total
            while remaining > 0:
                data = fh.read(min(1024 * 1024, remaining))
                if not data:
                    break
                remaining -= len(data)
                yield data

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(chunk_total),
        "Content-Type": "application/octet-stream",
    }
    if status_code == 206:
        headers["Content-Range"] = f"bytes {start}-{end}/{file_size}"

    return StreamingResponse(iter_file(), status_code=status_code, headers=headers)


@router.post("/parse-order")
async def parse_order(req: AiParseOrderRequest, conn: sqlite3.Connection = Depends(get_db)):
    return await ai_engine.parse_order_text(conn, req.text, prefer_llm=req.prefer_llm)


@router.post("/parse-parchi")
async def parse_parchi(
    image: UploadFile = File(...),
    note_hint: str = Form(default=""),
    prefer_llm: bool = Form(default=True),
    conn: sqlite3.Connection = Depends(get_db),
):
    img_bytes = await image.read()
    return await ai_engine.parse_parchi_image(conn, img_bytes, note_hint=note_hint, prefer_llm=prefer_llm)


@router.post("/craft-nudge")
async def craft_nudge(req: AiCraftNudgeRequest, conn: sqlite3.Connection = Depends(get_db)):
    try:
        return await ai_engine.craft_nudge_message(
            conn,
            household_id=req.household_id,
            basket_items=req.basket_items,
            language=req.language,
            kind=req.kind,
            prefer_llm=req.prefer_llm,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/munim-chat")
async def munim_chat(req: AiMunimChatRequest, conn: sqlite3.Connection = Depends(get_db)):
    hist = [{"role": m.role, "content": m.content} for m in req.history]
    return await ai_engine.munim_chat(conn, req.message, history=hist, prefer_llm=req.prefer_llm)


@router.post("/munim-chat/stream")
async def munim_chat_stream(req: AiMunimChatRequest, conn: sqlite3.Connection = Depends(get_db)):
    hist = [{"role": m.role, "content": m.content} for m in req.history]
    return StreamingResponse(
        ai_engine.stream_munim_chat_sse(conn, req.message, history=hist, prefer_llm=req.prefer_llm),
        media_type="text/event-stream",
    )


@router.get("/context")
def get_live_shop_context_endpoint(conn: sqlite3.Connection = Depends(get_db)):
    return ai_engine.build_live_shop_context(conn)


@router.post("/classify-sku")
async def classify_sku(req: AiClassifySkuRequest, conn: sqlite3.Connection = Depends(get_db)):
    return await ai_engine.classify_sku(conn, req.name, is_loose=req.is_loose, prefer_llm=req.prefer_llm)
