"""Operator settings, read from the environment."""
from __future__ import annotations

import os
import re
import uuid
from dataclasses import dataclass
from pathlib import Path

_SESSION_ID = re.compile(r"[A-Za-z0-9-]{1,64}")


@dataclass(frozen=True)
class Settings:
    state_dir: Path
    listen_host: str
    listen_port: int
    bearer_token: str
    side_chat_id: str
    auto_pair: bool


def _side_chat_id(state_dir: Path) -> str:
    """The side chat every notification goes to. The first run starts a new one and keeps its id."""
    configured = os.environ.get("MUSE_LINK_SIDE_CHAT_ID", "").strip()
    if configured:
        if not _SESSION_ID.fullmatch(configured):
            raise ValueError("MUSE_LINK_SIDE_CHAT_ID must be 1-64 letters, digits, or hyphens.")
        return configured
    path = state_dir / "side-chat-id"
    try:
        saved = path.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        saved = ""
    if _SESSION_ID.fullmatch(saved):
        return saved
    fresh = str(uuid.uuid4())
    path.write_text(fresh + "\n", encoding="utf-8")
    return fresh


def load() -> Settings:
    state_dir = Path(os.environ.get("MUSEGADGET_STATE_DIR", "/var/lib/muse-link"))
    state_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    token_file = os.environ.get("MUSE_LINK_TOKEN_FILE")
    if not token_file:
        raise ValueError("MUSE_LINK_TOKEN_FILE is required.")
    token = Path(token_file).read_text(encoding="utf-8").strip()
    if len(token) < 32:
        raise ValueError("The bearer token in MUSE_LINK_TOKEN_FILE must be at least 32 characters.")
    host, _, port = os.environ.get("MUSE_LINK_LISTEN", "127.0.0.1:8788").rpartition(":")
    return Settings(
        state_dir=state_dir,
        listen_host=host or "127.0.0.1",
        listen_port=int(port),
        bearer_token=token,
        side_chat_id=_side_chat_id(state_dir),
        auto_pair=os.environ.get("MUSE_LINK_AUTO_PAIR", "1") != "0",
    )
