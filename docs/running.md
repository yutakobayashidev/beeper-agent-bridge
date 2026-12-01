# Running the bridge

[日本語](ja/running.md)

The bridge connects to the Beeper Desktop API and serves MCP Events at `/mcp`. Run it on the same host as Beeper and keep the Desktop API on loopback.

```sh
BRIDGE_CONFIG_FILE=/etc/beeper-agent-bridge/config.json \
BRIDGE_DB_PATH=/var/lib/beeper-agent-bridge/bridge.sqlite \
BRIDGE_CREDENTIAL_KEY_FILE=/run/secrets/bridge-credential-key \
BEEPER_TOKEN="$(cat /run/secrets/beeper-token)" \
pnpm start
```

## Environment

| Variable | Purpose |
| --- | --- |
| `BRIDGE_CONFIG_FILE` | Operator configuration (JSON). See below. |
| `BRIDGE_DB_PATH` | Absolute SQLite path for subscriptions, deliveries, and checkpoints. |
| `BRIDGE_CREDENTIAL_KEY_FILE` | File with 32 random bytes in base64 that encrypts callback signing secrets. |
| `BRIDGE_LISTEN` | Listen address. Defaults to `127.0.0.1:8787`. |
| `BEEPER_API_URL` | Desktop API URL. Defaults to `http://127.0.0.1:23373`. |
| `BEEPER_TOKEN` | Desktop API token. |
| `BEEPER_HOST_ID` | Name of the Beeper host in checkpoints and events. Defaults to `beeper`. |

Create the encryption key with `head -c 32 /dev/urandom | base64`. Replacing the key makes stored subscription secrets unreadable.

## Configuration file

```json
{
  "connections": [
    { "id": "hermes", "tokenSha256": "<lowercase hex SHA-256 of the token>" },
    {
      "id": "muse",
      "tokenSha256": "<SHA-256 of the token>",
      "receiver": { "type": "webhook", "url": "http://muse-link:8788/v1/messages", "tokenFile": "/run/bridge/muse-link-token", "idempotent": true }
    }
  ],
  "callbackDestinations": { "http://hermes:8644": ["172.20.0.3"] }
}
```

`connections` lists agent connections. An agent sends `Authorization: Bearer <token>`, and the bridge identifies the connection from the token's hash. Subscriptions belong to one connection, which alone can refresh or cancel them. Compute the hash with `printf %s "$TOKEN" | sha256sum`.

`receiver` is where events go for an agent without MCP Events ([ADR 0003](adr/0003-agent-registered-subscriptions.md)). The connection gets tools to register subscriptions (`subscribe_chats`, `unsubscribe_chats`, `list_chat_subscriptions`). Their arguments choose only chats and event types, never the destination. The bridge posts the event JSON with the bearer token from `tokenFile` and the event ID as `Idempotency-Key`. `idempotent` states whether the receiver deduplicates on `Idempotency-Key`. When `true`, transient failures are retried with the same key; when `false`, uncertain sends become `unknown` and are never resent ([ADR 0002](adr/0002-event-delivery-pipeline.md)).

`callbackDestinations` allows callbacks on private networks, pinning each origin to the addresses its DNS must return. Only Tailscale, RFC 1918, and IPv6 unique local addresses qualify. Loopback and link-local addresses are rejected even when listed. Listed origins may use HTTP or a port other than 443. Other callbacks must use HTTPS on port 443 at a public address. Receiver URLs are written by the operator, so these rules do not apply to them; a receiver may be on loopback, such as `http://127.0.0.1:8788/...`.

## MCP Events compatibility

The bridge advertises the SEP-3415 `io.modelcontextprotocol/events` extension and also a top-level `events` key for clients built on the earlier design sketch. Errors use the SEP-3415 codes: `-32023` when there is no subscription to cancel and `-32027` when callback verification fails. The bridge does not replay history, so `cursor` is always `null` in deliveries and subscribe results.

## Run with Nix and Home Manager

The flake provides `packages.x86_64-linux.beeper-agent-bridge`, `packages.x86_64-linux.muse-link`, and the Home Manager module `homeManagerModules.default`. The module defines two user services and takes secrets as file paths, such as files placed by sops-nix.

```nix
{
  imports = [ inputs.beeper-agent-bridge.homeManagerModules.default ];
  services.beeper-agent-bridge = {
    enable = true;
    beeperTokenFile = config.sops.secrets.beeper-token.path;
    configFile = config.sops.templates."beeper-agent-bridge.json".path;
  };
  services.muse-link = {
    enable = true;
    sdkTokenFile = config.sops.secrets.muse-sdk-token.path;
  };
}
```

- The bridge listens on `127.0.0.1:8787` by default and starts after `beeper-server.service`. It creates its encryption key in the state directory on first start.
- muse-link listens on `127.0.0.1:8788` by default. It creates its bearer token on first start; set the bridge receiver's `tokenFile` to the same path. When unpaired, the log names the device to add in the Muse app.
- `services.muse-link.prompt` sets the text posted before each event (`MUSE_LINK_PROMPT_FILE`). Leave it unset to use the built-in prompt; see [Muse](integrations.md#muse).
- The muse-link package uses a certificate bundle without the roots the official SDK rejects, and never reads `/etc/ssl/certs`.
