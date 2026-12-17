"""
app.py -- Pixie AI Academic Advisor API Server
==============================================
Pure FastAPI service powering Pixie in the React portal.
"""

from __future__ import annotations

import os
import sys
import threading
from pathlib import Path
from typing import Any

import yaml
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str((ROOT / "../EduBot_Dataset_v1.2/scripts").resolve()))

cfg: dict[str, Any] = yaml.safe_load((ROOT / "config.yaml").read_text())


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)


_active_bots: dict[str, Any] = {}
_bots_lock = threading.Lock()


def _get_bot(sid: str):
    from bot import PixieBot, _get_db
    _get_db(sid)
    with _bots_lock:
        if sid not in _active_bots:
            _active_bots[sid] = PixieBot(session_sid=sid)
        return _active_bots[sid]


def build_server() -> FastAPI:
    """FastAPI app: JSON chat API for the portal's Pixie widget."""
    from auth_jwt import verify

    api = FastAPI(title="Pixie AI Advisor API", docs_url=None, redoc_url=None)
    origins = [
        o.strip()
        for o in os.environ.get("EDUBOT_CORS_ORIGINS", "http://localhost:5173").split(",")
        if o.strip()
    ]
    api.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
    )

    def _student(authorization: str | None) -> str:
        token = (authorization or "").removeprefix("Bearer ").strip()
        who = verify(token)
        if not who:
            raise HTTPException(401, "Invalid or expired session. Please log in again.")
        if who["role"] != "Student":
            raise HTTPException(403, "Pixie is available to students only.")
        return who["id"]

    @api.get("/")
    def root():
        return {"service": "pixie-api", "status": "ok"}

    @api.get("/api/health")
    def health():
        return {"status": "ok"}

    @api.post("/api/chat")
    def chat(body: ChatIn, authorization: str | None = Header(default=None)):
        sid = _student(authorization)
        try:
            bot = _get_bot(sid)
        except ValueError:
            raise HTTPException(404, "Your student record was not found.")
        try:
            return {"reply": bot.chat(body.message)}
        except Exception as e:
            raise HTTPException(503, f"Pixie is temporarily unavailable: {e}")

    @api.post("/api/chat/clear")
    def clear(authorization: str | None = Header(default=None)):
        sid = _student(authorization)
        with _bots_lock:
            bot = _active_bots.get(sid)
        if bot is not None:
            bot.clear_history()
        return {"status": "cleared"}

    return api


if __name__ == "__main__":
    import uvicorn

    from bot import warmup

    server_name = os.environ.get("GRADIO_SERVER_NAME", "0.0.0.0")
    server_port = int(os.environ.get("GRADIO_SERVER_PORT", "7860"))
    print(f"\nStarting Pixie API on http://localhost:{server_port}\n")
    threading.Thread(target=warmup, daemon=True, name="pixie-warmup").start()
    uvicorn.run(build_server(), host=server_name, port=server_port)
