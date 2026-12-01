# Beeper hosts

[日本語](ja/beeper-hosts.md)

Verify that the host can return a chat before configuring events. Use the same Beeper instance for chat discovery and live events.

## Beeper Desktop

1. Sign in and open **Settings → Developers**. Enable the Desktop API.
2. Connect the agent to the built-in MCP, normally at `http://127.0.0.1:23373/v0/mcp`. Use Beeper's OAuth authorization server with compatible clients and approve access in Desktop. For clients that accept a fixed bearer, create a token in Developer settings.
3. List or search chats through MCP. For the event bridge, verify WebSocket discovery and authenticate to the endpoint reported by `GET /v1/info`.

Keep Desktop running while monitoring. See the [Beeper MCP guide](https://developers.beeper.com/desktop-api/mcp/) and [WebSocket guide](https://developers.beeper.com/desktop-api/websocket-experimental/).

## Beeper Server

Install the native `beeper-server` and `beeper-cli` packages. The [Home Manager example](../examples/nix/beeper-server.nix) expects these packages from your Nix package set. One source is [nur-packages](https://github.com/yutakobayashidev/nur-packages/tree/main/pkgs/beeper-server). Apply the module and use an interactive terminal on the server to complete sign-in.

```sh
systemctl --user status beeper-server
beeper-cli setup --remote http://127.0.0.1:23373 --target headless --email YOUR_EMAIL
beeper-cli status --target headless --json
beeper-cli chats list --target headless --limit 1
```

When systemd manages the binary, use the remote CLI target. Keep the server state in `~/.local/state/beeper-server` and protect and persist the CLI credentials. Enable user lingering if the service should keep running after logout. If the nightly binary crashes before opening the port, check its runtime and ELF patching toolchain. The original Nix deployment used stable nixpkgs for both. [Original Nix deployment notes](https://github.com/yutakobayashidev/dotnix/blob/main/docs/beeper-server.md)

This route uses terminal verification for Beeper account login. For remote MCP access, configure a private HTTPS proxy that forwards only `/v0/mcp` and adds the upstream bearer from a runtime secret. Restrict access at the ingress. The proxy forwards the full upstream tool set, including message writes. The [Caddy example](../examples/nix/Caddyfile) listens on a private Unix socket. Create its runtime directory for the proxy service, supply `BEEPER_MCP_TOKEN` through a runtime credential, and point a private TLS ingress at the socket. Keep the Beeper WebSocket on loopback and run the bridge alongside Beeper. [Reference proxy](https://github.com/yutakobayashidev/dotnix/blob/main/systems/nixos/UM790-Pro/beeper-mcp.nix)

## BeeperBox

[BeeperBox](https://github.com/hamr0/beeperbox) runs Beeper Desktop in Docker and provides noVNC for setup. Its bundled MCP is BeeperBox's own server. Use it as an optional connector after checking that it returns the chat ID used by the underlying Desktop API. For the standard Beeper MCP, verify availability on the Desktop API for the image you deploy.

```sh
docker compose -f examples/docker/compose.yaml up -d
```

1. On the Docker host, open `http://127.0.0.1:6080/vnc.html`. On a remote host, forward the loopback port through SSH.
2. Sign in to Desktop, enable the API in Developer settings, and create an API token.
3. If using BeeperBox's MCP, set `BEEPER_TOKEN` in a local protected environment file and rerun Compose with `--env-file /path/to/beeperbox.env`. The example binds the API and MCP to loopback.
4. Verify a chat lookup and a live WebSocket event on the selected version before using this host with the bridge.

BeeperBox also provides its own opt-in outbound Webhook. See its upstream guide for that mode. The bridge described here uses per-subscriber chat filters.
