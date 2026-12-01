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

`callbackDestinations` allows callbacks on private networks, pinning each origin to the addresses its DNS must return. Only Tailscale, RFC 1918, and IPv6 unique local addresses qualify. Loopback and link-local addresses are rejected even when listed. Listed origins may use HTTP or a port other than 443. Other callbacks must use HTTPS on port 443 at a public address. Receiver URLs follow the same rules.

## MCP Events compatibility

The bridge advertises the SEP-3415 `io.modelcontextprotocol/events` extension and also a top-level `events` key for clients built on the earlier design sketch. Errors use the SEP-3415 codes: `-32023` when there is no subscription to cancel and `-32027` when callback verification fails. The bridge does not replay history, so `cursor` is always `null` in deliveries and subscribe results.
