"""A send-only Muse gadget built on the official SDK's Service.

The SDK keeps the connection: token rotation, VM lookup, reconnect backoff, and unpairing. This
subclass registers no commands, so Muse cannot run anything on this machine, and uses the
session to deliver queued notifications one at a time.
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field

from musegadget.link_client import LinkSession, Outcome
from musegadget.service import Service

from muse_link.store import Store

log = logging.getLogger(__name__)
SEND_TIMEOUT_S = 60
IDLE_POLL_S = 5


class SendOnlyExecutor:
    """Advertises no commands and refuses any that arrive."""

    def specs(self, **_unused) -> dict:
        return {}

    def run(self, command: str, params: dict, timeout_ms: int | None = None) -> dict:
        return {"ok": False, "error": "this device runs no commands"}


def outcome_of(reply: dict) -> tuple[str, str | None]:
    """Map the VM's answer to a delivery status. Only a definite refusal is a failure."""
    if reply.get("ok"):
        return "sent", None
    status = reply.get("status")
    if isinstance(status, int) and 400 <= status < 500:
        return "failed", f"http_{status}"
    return "unknown", f"http_{status}" if isinstance(status, int) else "no_status"


@dataclass
class MuseLink(Service):
    store: Store | None = None
    side_chat_id: str = ""
    wake: asyncio.Event = field(default_factory=asyncio.Event)

    async def serve(self, session: LinkSession, vm: dict, stop: asyncio.Event) -> Outcome:
        sender = asyncio.ensure_future(self._deliver(session, stop))
        try:
            return await session.run(stop)
        finally:
            sender.cancel()
            await asyncio.gather(sender, return_exceptions=True)

    async def _deliver(self, session: LinkSession, stop: asyncio.Event) -> None:
        assert self.store is not None
        await session.registered.wait()
        log.info("registered as a send-only device; delivering to side chat %s", self.side_chat_id)
        while not stop.is_set() and session.registered.is_set():
            pending = self.store.claim_next()
            if pending is None:
                self.wake.clear()
                try:
                    await asyncio.wait_for(self.wake.wait(), IDLE_POLL_S)
                except asyncio.TimeoutError:
                    pass
                continue
            try:
                reply = await asyncio.wait_for(session.send_chat(pending.text, session_id=self.side_chat_id), SEND_TIMEOUT_S)
                status, error = outcome_of(reply)
            except asyncio.CancelledError:
                self.store.settle(pending.id, "unknown", "interrupted")
                raise
            except Exception as exc:  # the send may have reached the Muse
                status, error = "unknown", type(exc).__name__
            self.store.settle(pending.id, status, error)
            log.info("%s: %s%s", pending.id, status, f" ({error})" if error else "")
