"""HTTP intake: POST /v1/messages and GET /v1/messages/<receipt>.

Callers authenticate with a bearer token and may pass Idempotency-Key, so a retry never posts
twice. The destination is fixed by the operator; a request cannot choose another chat.
"""
from __future__ import annotations

import hmac
import json
import re
from collections.abc import Callable
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from muse_link.config import DEFAULT_PROMPT
from muse_link.store import Store

MAX_BODY_BYTES = 32 * 1024
_IDEMPOTENCY_KEY = re.compile(r"[\x21-\x7e]{1,128}")
_RECEIPT_PATH = re.compile(r"/v1/messages/(rcpt_[0-9a-f]{24})")


def notification_text(body: bytes, prompt: str = DEFAULT_PROMPT) -> str:
    """A `text` field is posted as is. Any other JSON is an event, posted after the operator's prompt."""
    payload = json.loads(body)
    if isinstance(payload, dict) and isinstance(payload.get("text"), str) and set(payload) == {"text"}:
        if not payload["text"].strip():
            raise ValueError("text is empty")
        return payload["text"]
    return prompt + "\n" + json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def make_server(host: str, port: int, token: str, store: Store, wake: Callable[[], None],
                prompt: str = DEFAULT_PROMPT) -> ThreadingHTTPServer:
    expected = ("Bearer " + token).encode()

    class Handler(BaseHTTPRequestHandler):
        server_version = "muse-link"
        sys_version = ""

        def log_message(self, format: str, *args) -> None:  # noqa: A002 - stdlib signature
            pass  # request lines carry receipt ids only, but stay quiet like the SDK

        def _reply(self, status: HTTPStatus, body: dict | None = None) -> None:
            data = json.dumps(body).encode() if body is not None else b""
            self.send_response(status)
            self.send_header("Cache-Control", "no-store")
            if body is not None:
                self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _authorized(self) -> bool:
            supplied = self.headers.get("Authorization", "").encode()
            if hmac.compare_digest(supplied, expected):
                return True
            self._reply(HTTPStatus.UNAUTHORIZED, {"error": "unauthorized"})
            return False

        def do_GET(self) -> None:  # noqa: N802 - stdlib name
            if self.path == "/healthz":
                return self._reply(HTTPStatus.OK, {"ok": True})
            match = _RECEIPT_PATH.fullmatch(self.path)
            if not match:
                return self._reply(HTTPStatus.NOT_FOUND, {"error": "not_found"})
            if not self._authorized():
                return
            receipt = store.get(match.group(1))
            if receipt is None:
                return self._reply(HTTPStatus.NOT_FOUND, {"error": "not_found"})
            self._reply(HTTPStatus.OK, {"receiptId": receipt.id, "status": receipt.status})

        def do_POST(self) -> None:  # noqa: N802 - stdlib name
            if self.path != "/v1/messages":
                return self._reply(HTTPStatus.NOT_FOUND, {"error": "not_found"})
            if not self._authorized():
                return
            try:
                length = int(self.headers.get("Content-Length", ""))
            except ValueError:
                return self._reply(HTTPStatus.LENGTH_REQUIRED, {"error": "length_required"})
            if length > MAX_BODY_BYTES:
                return self._reply(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "too_large"})
            key = self.headers.get("Idempotency-Key")
            if key is not None and not _IDEMPOTENCY_KEY.fullmatch(key):
                return self._reply(HTTPStatus.BAD_REQUEST, {"error": "invalid_idempotency_key"})
            try:
                text = notification_text(self.rfile.read(length), prompt)
            except (ValueError, UnicodeDecodeError):
                return self._reply(HTTPStatus.BAD_REQUEST, {"error": "invalid_json"})
            receipt = store.accept(text, key)
            if not receipt.duplicate:
                wake()
            self._reply(
                HTTPStatus.OK if receipt.duplicate else HTTPStatus.ACCEPTED,
                {"receiptId": receipt.id, "status": receipt.status, "duplicate": receipt.duplicate},
            )

    return ThreadingHTTPServer((host, port), Handler)
