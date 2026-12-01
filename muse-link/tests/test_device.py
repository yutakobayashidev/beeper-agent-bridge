import asyncio

from muse_link.device import MuseLink, SendOnlyExecutor, outcome_of
from muse_link.store import Store


class FakeIdentity:
    node_id = "node"

    def for_pairing(self, _pairing):
        return self


class FakeSession:
    def __init__(self, replies):
        self.registered = asyncio.Event()
        self.registered.set()
        self.replies = list(replies)
        self.sent = []

    async def send_chat(self, text, session_id=None):
        self.sent.append((text, session_id))
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply


def test_registers_no_commands():
    assert SendOnlyExecutor().specs(node_id="n") == {}
    assert SendOnlyExecutor().run("system.run", {})["ok"] is False


def test_maps_replies_to_outcomes():
    assert outcome_of({"ok": True, "status": 200}) == ("sent", None)
    assert outcome_of({"ok": False, "status": 403}) == ("failed", "http_403")
    assert outcome_of({"ok": False, "status": 502}) == ("unknown", "http_502")


def test_delivers_one_at_a_time_and_never_resends_unknown(tmp_path):
    store = Store(tmp_path / "db.sqlite")
    sent = store.accept("one", "evt_1")
    lost = store.accept("two", "evt_2")
    refused = store.accept("three", "evt_3")
    session = FakeSession([{"ok": True, "status": 200}, TimeoutError(), {"ok": False, "status": 400}])
    link = MuseLink(identity=FakeIdentity(), executor=SendOnlyExecutor(), guide=None, store=store, side_chat_id="chat-1")

    async def scenario():
        stop = asyncio.Event()
        task = asyncio.ensure_future(link._deliver(session, stop))
        for _ in range(50):
            await asyncio.sleep(0.01)
            if len(session.sent) == 3:
                break
        stop.set()
        link.wake.set()
        await asyncio.wait_for(task, 1)

    asyncio.run(scenario())
    assert [s for _, s in session.sent] == ["chat-1"] * 3
    assert (store.get(sent.id).status, store.get(lost.id).status, store.get(refused.id).status) == ("sent", "unknown", "failed")
    assert store.claim_next() is None
