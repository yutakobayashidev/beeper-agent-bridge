# Beeper hosts

[日本語](ja/beeper-hosts.md)

Verify that the host can return a chat before configuring events. Use the same Beeper instance for chat discovery and live events.

## Beeper Desktop

1. Sign in and open **Settings → Developers**. Enable the Desktop API.
2. Connect the agent to the built-in MCP, normally at `http://127.0.0.1:23373/v0/mcp`. Use Beeper's OAuth authorization server with compatible clients and approve access in Desktop. For clients that accept a fixed bearer, create a token in Developer settings.
3. List or search chats through MCP. For the event bridge, verify WebSocket discovery and authenticate to the endpoint reported by `GET /v1/info`.

Keep Desktop running while monitoring. See the [Beeper MCP guide](https://developers.beeper.com/desktop-api/mcp/) and [WebSocket guide](https://developers.beeper.com/desktop-api/websocket-experimental/).

## Beeper Server

Install the native `beeper-server` and `beeper-cli` packages. With Nix, the [Home Manager example](../examples/home-manager/) runs Beeper Server and the bridge together; it takes both packages from this repository's flake, which builds them from [nur-packages](https://github.com/yutakobayashidev/nur-packages/tree/main/pkgs/beeper-server). Start the server and use an interactive terminal on it to complete sign-in.

```sh
systemctl --user status beeper-server
beeper-cli setup --remote http://127.0.0.1:23373 --target headless --email YOUR_EMAIL
beeper-cli status --target headless --json
beeper-cli chats list --target headless --limit 1
```

The bridge and agents authenticate to Beeper Server with the session token it stores at sign-in. The token can do anything the account can, including sending messages, so write it straight to a file without printing it. For the [Docker setup](running.md#docker):

```sh
(umask 077; sqlite3 -readonly ~/.local/state/beeper-server/account.db \
  'SELECT access_token FROM account LIMIT 1' > docker/.state/beeper-token)
```

When systemd manages the binary, use the remote CLI target. Keep the server state in `~/.local/state/beeper-server` and protect and persist the CLI credentials. Enable user lingering if the service should keep running after logout. If the nightly binary crashes before opening the port, check its runtime and ELF patching toolchain. The original Nix deployment used stable nixpkgs for both. [Original Nix deployment notes](https://github.com/yutakobayashidev/dotnix/blob/main/docs/beeper-server.md)

This route uses terminal verification for Beeper account login. For remote MCP access, configure a private HTTPS proxy that forwards only `/v0/mcp` and adds the upstream bearer from a runtime secret. Restrict access at the ingress. The proxy forwards the full upstream tool set, including message writes. The [Caddy example](../examples/beeper-mcp-proxy/Caddyfile) listens on a private Unix socket. Create its runtime directory for the proxy service, supply `BEEPER_MCP_TOKEN` through a runtime credential, and point a private TLS ingress at the socket. Keep the Beeper WebSocket on loopback and run the bridge alongside Beeper. [Reference proxy](https://github.com/yutakobayashidev/dotnix/blob/main/systems/nixos/UM790-Pro/beeper-mcp.nix)
