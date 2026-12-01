"""Entry point: serve HTTP, keep the Muse connection, and open pairing when unpaired."""
from __future__ import annotations

import argparse
import asyncio
import logging
import signal
import threading
import time

from musegadget import config as sdk_config
from musegadget import identity

from muse_link import config
from muse_link.device import MuseLink, SendOnlyExecutor
from muse_link.http_api import make_server
from muse_link.store import Store

log = logging.getLogger("muse_link")
PAIR_WINDOW_S = 600
PAIR_CHECK_S = 30


def pair_once() -> bool:
    """Open the Bluetooth setup window once. Only this path needs D-Bus and BlueZ."""
    from musegadget.pair import PairOutcome, pair

    def opened(window) -> None:
        log.warning("not paired: in the Muse app, open Settings > Devices > Add Device and choose %s "
                    "(open for %d minutes)", window.ble_name, window.timeout_s // 60)

    result = pair(on_open=opened, timeout_s=PAIR_WINDOW_S)
    if result.outcome is PairOutcome.INVALID_SDK_TOKEN:
        log.error("pairing refused: %s", result.sdk_token_problem)
    return result.outcome in (PairOutcome.PAIRED, PairOutcome.ALREADY_PAIRED)


def pairing_supervisor(stop: threading.Event) -> None:
    """Keep the device paired: whenever no pairing is saved, open a setup window."""
    while not stop.is_set():
        if sdk_config.load_json(sdk_config.PAIRING_FILE) is None:
            try:
                if pair_once():
                    log.info("paired")
            except Exception as exc:  # e.g. no D-Bus socket or Bluetooth adapter
                log.error("cannot open Bluetooth pairing (%s); retrying in %d s", type(exc).__name__, PAIR_WINDOW_S)
                stop.wait(PAIR_WINDOW_S)
        stop.wait(PAIR_CHECK_S)


def run() -> int:
    settings = config.load()
    store = Store(settings.state_dir / "muse-link.sqlite")
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    link = MuseLink(identity=identity.load_or_create(), executor=SendOnlyExecutor(),
                    sdk_token=sdk_config.sdk_token(), display_name="muse-link", guide=None,
                    store=store, side_chat_id=settings.side_chat_id)
    server = make_server(settings.listen_host, settings.listen_port, settings.bearer_token, store,
                         lambda: loop.call_soon_threadsafe(link.wake.set), settings.prompt)
    threading.Thread(target=server.serve_forever, name="http", daemon=True).start()
    log.info("listening on %s:%d", settings.listen_host, settings.listen_port)
    stop_pairing = threading.Event()
    if settings.auto_pair:
        threading.Thread(target=pairing_supervisor, args=(stop_pairing,), name="pairing", daemon=True).start()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, link.stop)
    try:
        loop.run_until_complete(link.run())
    finally:
        stop_pairing.set()
        server.shutdown()
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="muse-link")
    parser.add_argument("command", nargs="?", default="run", choices=["run", "pair"])
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("websockets").setLevel(logging.WARNING)  # its debug logs carry the Authorization header
    if args.command == "pair":
        return 0 if pair_once() else 1
    return run()


if __name__ == "__main__":
    raise SystemExit(main())
