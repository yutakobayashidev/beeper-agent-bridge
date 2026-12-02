# Development environment

[日本語](ja/dev-environment.md)

Run Beeper Server, the bridge, and Hermes in a disposable Docker Compose stack, without touching an everyday Hermes or Beeper Server.

## Requirements

- Docker and Nix on x86_64 Linux
- A Beeper account and another signed-in device, such as a phone
- A Mistral API key for Hermes. Avoid OAuth logins such as Codex: a second login of the same account makes the provider revoke the everyday Hermes token.

## Start

1. Build the Beeper Server image. Beeper's binaries are unfree, so build it locally and do not push it to a registry.

   ```sh
   nix build .#beeper-server-image && docker load < result
   ```

2. Create the local secrets. `dev/.env` and `dev/.state/` stay out of Git.

   ```sh
   dev/setup.sh
   ```

3. Add `MISTRAL_API_KEY` to `dev/.env`, then start only Beeper.

   ```sh
   docker compose -f dev/compose.yaml up -d beeper
   ```

4. Sign Beeper in with an email code. The script writes the token to `dev/.env` without printing it.

   ```sh
   dev/beeper-login.sh
   ```

5. Approve the new device from another device by comparing emojis on both. This is needed to read encrypted history; new messages arrive without it.

   ```sh
   dev/beeper-verify.sh
   ```

6. Start the rest.

   ```sh
   docker compose -f dev/compose.yaml up -d --build
   ```

## Services

| Service | Contents |
| --- | --- |
| `beeper` | Beeper Server and CLI from nur-packages, built into an image with Nix. Data lives in the `beeper-data` volume. |
| `bridge` | Built from `bridge/`. It accepts Hermes as the `hermes` connection. |
| `hermes-tls` | Caddy terminating TLS in front of the Hermes webhook listener. |
| `hermes` | The official image. It registers the standard Beeper MCP and the bridge MCP (`events: true`) and receives webhooks on port 8644. |

Hermes subscribes only with an `https://` callback, so `hermes-tls` (Caddy) terminates TLS with its local CA and forwards to port 8644. Only the bridge trusts that root certificate. `dev/.state/bridge-config.json` allows the callback origin `https://hermes-tls` pinned to `172.28.5.11`. It is unreachable from outside the Compose network.

## Token

On a headless Beeper Server, OAuth approval needs the Beeper app's UI. The stack therefore uses the session token the server stores at sign-in as the Desktop API and MCP bearer, as the production setup does. The token can do anything, including sending, so keep it in `dev/.env`.

## Clean up

```sh
docker compose -f dev/compose.yaml down -v
```

This removes all local state, but the signed-in device stays on the Beeper account. The Desktop API has no sign-out operation, so remove the device from Beeper's settings on another device.

## Muse notifications (muse-link)

`muse-link` is a send-only device that posts incoming notifications to a Muse side chat ([ADR 0004](adr/0004-muse-send-only-gadget.md)). It registers no commands with Muse, so Muse cannot run anything on this machine.

1. Issue a Gadget SDK token at [gadgets.muse.ai](https://gadgets.muse.ai/settings/sdk-tokens) and set `MUSE_SDK_TOKEN` in `dev/.env`.
2. Start it with `docker compose -f dev/compose.yaml up -d muse-link`.
3. When unpaired, the log asks you to add `MuseGadgetXXXXXX`. In the Muse app, turn on Developer mode under **Settings > Devices**, then choose that device under **Add Device**. This is the only time Bluetooth is used.

Send notifications with `POST http://muse-link:8788/v1/messages`, `Authorization: Bearer <value of dev/.state/muse-link-token>`, and `Idempotency-Key`. `{"text": "..."}` is posted as is; any other JSON is posted after the prompt (see [muse-link](../muse-link/README.md#http-api)). A repeated `Idempotency-Key` is not posted again for seven days. A notification whose outcome became uncertain after sending started is marked `unknown` and never resent automatically.

The bridge has a `muse` connection whose events go to muse-link. Call the bridge MCP (`http://bridge:8787/mcp`) with the token in `dev/.state/muse-connection-token` and subscribe with `subscribe_chats`. Messages you send to Note to self are `beeper.message.sent`, so include both event types when testing.
