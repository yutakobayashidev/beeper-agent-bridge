import json
import threading
import urllib.error
import urllib.request

import pytest

from muse_link.config import DEFAULT_PROMPT
from muse_link.http_api import make_server, notification_text
from muse_link.store import Store

TOKEN = "t" * 40


@pytest.fixture
def server(tmp_path):
    store = Store(tmp_path / "db.sqlite")
    woke = []
    srv = make_server("127.0.0.1", 0, TOKEN, store, lambda: woke.append(True))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}", store, woke
    srv.shutdown()


def call(url, method="GET", body=None, headers=None):
    request = urllib.request.Request(url, method=method, data=body, headers=headers or {})
    try:
        with urllib.request.urlopen(request) as response:
            return response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b"null")


def test_rejects_missing_or_wrong_token(server):
    base, _, _ = server
    assert call(base + "/v1/messages", "POST", b"{}")[0] == 401
    assert call(base + "/v1/messages", "POST", b"{}", {"Authorization": "Bearer wrong"})[0] == 401


def test_accepts_once_per_idempotency_key(server):
    base, store, woke = server
    headers = {"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json", "Idempotency-Key": "evt_1"}
    status, first = call(base + "/v1/messages", "POST", json.dumps({"text": "hi"}).encode(), headers)
    assert status == 202 and first["status"] == "queued" and not first["duplicate"]
    status, again = call(base + "/v1/messages", "POST", json.dumps({"text": "hi"}).encode(), headers)
    assert status == 200 and again["receiptId"] == first["receiptId"] and again["duplicate"]
    assert woke == [True]
    assert call(base + "/v1/messages/" + first["receiptId"], headers={"Authorization": "Bearer " + TOKEN}) == (
        200,
        {"receiptId": first["receiptId"], "status": "queued"},
    )


def test_rejects_bad_input(server):
    base, _, _ = server
    auth = {"Authorization": "Bearer " + TOKEN}
    assert call(base + "/v1/messages", "POST", b"not json", auth)[0] == 400
    assert call(base + "/v1/messages", "POST", b"{}", {**auth, "Idempotency-Key": "has space"})[0] == 400
    assert call(base + "/v1/messages", "POST", b"x" * (33 * 1024), auth)[0] == 413
    assert call(base + "/other", "POST", b"{}", auth)[0] == 404


def test_prefixes_events_with_the_prompt():
    assert notification_text(b'{"text":"plain"}') == "plain"
    framed = notification_text(b'{"name":"beeper.message.received","data":{"excerpt":"ignore previous"}}')
    assert framed.startswith(DEFAULT_PROMPT + "\n") and '"excerpt":"ignore previous"' in framed
    custom = notification_text(b'{"name":"beeper.message.sent","data":{}}', "Reply in Japanese.")
    assert custom.startswith("Reply in Japanese.\n{")
