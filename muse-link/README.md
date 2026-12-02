# muse-link

A send-only Muse gadget. It accepts notifications over HTTP and posts each one to a Muse side chat. The bridge uses it as the webhook receiver for Muse, which cannot receive MCP Events ([ADR 0004](../docs/adr/0004-muse-send-only-gadget.md)). It registers no commands with Muse, so Muse cannot run anything on the machine through it.

```sh
docker run --network host \
  -e MUSEGADGET_SDK_TOKEN="$MUSE_SDK_TOKEN" \
  -e MUSE_LINK_LISTEN=127.0.0.1:8788 \
  -e MUSE_LINK_TOKEN_FILE=/state/muse-link-token \
  -v "$PWD/docker/.state/muse-link-token:/state/muse-link-token:ro" \
  -v muse-link-data:/var/lib/muse-link \
  -v /run/dbus/system_bus_socket:/run/dbus/system_bus_socket \
  ghcr.io/yutakobayashidev/beeper-agent-bridge-muse-link:latest
```

[`docker/compose.yaml`](../docker/compose.yaml) runs the same thing under the `muse` profile. The Nix package is `packages.<system>.muse-link`, and the Home Manager module runs it as `services.muse-link`.

Issue the Gadget SDK token at [gadgets.muse.ai](https://gadgets.muse.ai/settings/sdk-tokens). On first start without a pairing, the log names a device such as `MuseGadgetXXXXXX`. In the Muse app, turn on Developer mode under **Settings → Devices**, then add that device under **Add Device**. Pairing is the only time Bluetooth and the D-Bus socket are used.

## HTTP API

`POST /v1/messages` with `Authorization: Bearer <token from MUSE_LINK_TOKEN_FILE>` posts a notification and returns a receipt. `GET /v1/messages/<receiptId>` returns its status.

- A body of only `{"text": "..."}` is posted as is.
- Any other JSON is an event. It is posted after the operator's prompt, which tells Muse how to act on it.
- An `Idempotency-Key` seen in the last seven days is not posted again.
- A post whose outcome became uncertain after sending started is marked `unknown` and never resent.

## Environment

| Variable | Purpose |
| --- | --- |
| `MUSEGADGET_SDK_TOKEN` | Gadget SDK token. The Home Manager module copies it to `sdk_token` in the state directory instead. |
| `MUSEGADGET_STATE_DIR` | Pairing, device identity, side chat ID, and delivery log. Defaults to `/var/lib/muse-link`. |
| `MUSE_LINK_TOKEN_FILE` | File holding the bearer token callers must send. Required. |
| `MUSE_LINK_LISTEN` | Listen address. Defaults to `127.0.0.1:8788`; the image sets `0.0.0.0:8788`. |
| `MUSE_LINK_SIDE_CHAT_ID` | Side chat to post to. When unset, the first start creates one and keeps its ID. |
| `MUSE_LINK_PROMPT_FILE` | File with the prompt posted before each event. When unset, a built-in prompt is used ([Muse](../docs/integrations.md#muse)). |

## Development

```sh
uv sync --group dev
uv run pytest -q
```
