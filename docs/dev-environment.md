# Development environment

[日本語](ja/dev-environment.md)

Run Beeper Server, the bridge, and Hermes in a disposable Docker Compose stack, without touching an everyday Hermes or Beeper Server.

## Requirements

- Docker and Nix on x86_64 Linux
- A Beeper account and another signed-in device, such as a phone
- A model API key for Hermes

## Start

1. Build the Beeper Server image. Beeper's binaries are unfree, so build it locally and do not push it to a registry.

   ```sh
   nix build .#beeper-server-image && docker load < result
   ```

2. Create the local secrets. `dev/.env` and `dev/.state/` stay out of Git.

   ```sh
   dev/setup.sh
   ```

3. Add a model API key to `dev/.env`, then start only Beeper.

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
| `bridge` | This repository. It accepts Hermes as the `hermes` connection. |
| `hermes` | The official image. It registers the standard Beeper MCP and the bridge MCP (`events: true`) and receives webhooks on port 8644. |

`dev/.state/bridge-config.json` allows the Hermes callback origin `http://hermes:8644` pinned to `172.28.5.10`. It is unreachable from outside the Compose network.

## Token

On a headless Beeper Server, OAuth approval needs the Beeper app's UI. The stack therefore uses the session token the server stores at sign-in as the Desktop API and MCP bearer, as the production setup does. The token can do anything, including sending, so keep it in `dev/.env`.

## Clean up

```sh
docker compose -f dev/compose.yaml down -v
```

This removes all local state, but the signed-in device stays on the Beeper account. The Desktop API has no sign-out operation, so remove the device from Beeper's settings on another device.
