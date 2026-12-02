# Agent integrations

[日本語](ja/integrations.md)

An agent connects to two MCP servers: Beeper MCP, to find chats and read context, and the bridge's MCP (`/mcp`), to register subscriptions. When a new message arrives, the bridge sends the event to the subscription's receiver, and the agent starts work from there.

| Agent | How events arrive | What the operator configures | Verification |
| --- | --- | --- | --- |
| Hermes Agent | MCP Events. Hermes subscribes and receives events on its gateway webhook. | Agent connection, Hermes MCP and webhook settings, allowed private callback origin | Verified on v0.23.5, from subscription to run start |
| Muse | Muse subscribes through the subscription tools; muse-link posts to a side chat. | Agent connection with muse-link as its receiver, muse-link pairing, Muse custom connector | Verified, from subscription to the side-chat post |
| Grok Bot | Grok Bot subscribes through the subscription tools; the bridge posts to a routine's webhook trigger. | Agent connection with the routine URL and key as its receiver | Not verified |
| ChatGPT Dots | MCP Events. ChatGPT subscribes and receives events on an OpenAI callback. | Agent connection, Secure MCP Tunnel, ChatGPT plugin | Not verified |

## Before you connect an agent

1. Start the bridge as described in [running the bridge](running.md). Run it on the same host as Beeper.
2. Give each agent its own agent connection: a bearer token the agent holds, and the token's SHA-256 in `connections` in the bridge configuration. The Docker quick start already created one connection, `agent`, with its token in `docker/.state/agent-token`; use it for your first agent. To add a connection, create a token, add an entry with its SHA-256, and restart the bridge.

   ```sh
   TOKEN="$(head -c 32 /dev/urandom | base64 | tr -d '/+=')"
   printf %s "$TOKEN" | sha256sum
   ```

   | Setup | Configuration file | Restart |
   | --- | --- | --- |
   | Docker | `docker/.state/config.json` | `docker compose -f docker/compose.yaml restart bridge` |
   | Home Manager | The file `services.beeper-agent-bridge.configFile` points to | `systemctl --user restart beeper-agent-bridge` |

3. Point the agent's Beeper MCP at the same Beeper instance the bridge watches. Beeper MCP returns short local chat IDs such as `330`. When a subscription arrives, the bridge asks that same Beeper for the canonical ID. An ID found on another instance cannot be resolved.
4. Decide how the agent and the bridge reach each other; see [network access](#network-access).

Delivery outcomes are stored in the bridge's SQLite database: `docker/.state/data/bridge.sqlite` with Docker, `~/.local/state/beeper-agent-bridge/bridge.sqlite` with Home Manager. `acknowledged` means an acknowledgement; `unknown` means an unknown outcome.

```sh
sqlite3 docker/.state/data/bridge.sqlite \
  "select status, last_error, count(*) from deliveries group by status, last_error;"
```

## Network access

The bridge and Beeper listen on loopback. An agent on the same host connects to them directly. Any other agent needs a way in, and the bridge needs a way out to wherever events are delivered.

| Agent | Agent to the bridge and Beeper MCP | Bridge to the agent |
| --- | --- | --- |
| Hermes Agent | Loopback on the same host, or a [tailnet](#publish-the-bridge-on-a-tailnet) | Hermes's webhook over HTTPS. A tailnet address must be [allowed](#receive-callbacks-on-a-tailnet). |
| Muse | [Tailnet](#publish-the-bridge-on-a-tailnet), through Muse's Tailscale integration | muse-link on loopback. muse-link connects out to Muse. |
| Grok Bot | [Tailnet](#publish-the-bridge-on-a-tailnet), through Grok Bot's Tailscale plugin | The routine's public URL, over outbound HTTPS |
| ChatGPT Dots | [OpenAI Secure MCP Tunnel](#chatgpt-dots), which needs only outbound HTTPS | OpenAI's public callback, over outbound HTTPS |

### Publish the bridge on a tailnet

Keep `BRIDGE_LISTEN` on loopback and put Tailscale Serve in front of it on the bridge's host. Serve terminates HTTPS with the machine's tailnet certificate and is reachable only from the tailnet, not from the internet.

```sh
tailscale serve --bg --https=443 http://127.0.0.1:8787
```

The agent's MCP URL is then `https://<machine>.<tailnet>.ts.net/mcp`. If port 443 is taken, Serve also offers 8443 and 10000; add the port to the URL. The tailnet needs MagicDNS and HTTPS certificates turned on.

Limit who can reach the port in the tailnet policy. This grant lets only the agent's device connect:

```json
{ "src": ["<agent device or tag>"], "dst": ["<bridge machine>"], "ip": ["tcp:443"] }
```

The bridge still requires the agent connection's bearer token and answers 401 without it.

### Give a remote agent Beeper MCP

A remote agent also needs Beeper MCP, which Beeper serves only on loopback and which expects Beeper's own token. Run a proxy that forwards `/v0/mcp` alone and adds the token, then publish it the same way on another port. [`examples/beeper-mcp-proxy/Caddyfile`](../examples/beeper-mcp-proxy/Caddyfile) is such a proxy listening on a Unix socket:

```sh
tailscale serve --bg --https=8443 unix:/run/beeper-mcp/gateway.sock
```

Beeper MCP includes tools that send messages, so restrict this port in the tailnet policy to the agents that should have them.

### Receive callbacks on a tailnet

An agent that uses MCP Events names its own callback URL. To keep an agent from pointing the bridge at internal services, the bridge accepts only public HTTPS callbacks on port 443 unless you allow the origin. For a callback on a tailnet:

1. On the agent's host, publish the webhook listener with Serve so it has an `https://` URL. For Hermes:

   ```sh
   tailscale serve --bg --https=443 --set-path=/webhooks http://127.0.0.1:8644/webhooks
   ```

2. Allow that origin in the bridge configuration, pinned to the addresses the name resolves to. Run `tailscale ip` on the agent's host and list both the IPv4 and the IPv6 address.

   ```json
   {
     "callbackDestinations": {
       "https://<agent machine>.<tailnet>.ts.net": ["100.64.0.10", "fd7a:115c:a1e0::10"]
     }
   }
   ```

3. With Docker, let the bridge container resolve tailnet names by uncommenting `dns` in [`docker/compose.yaml`](../docker/compose.yaml). Docker can give a container public DNS servers instead of the host's resolver, and those do not know `ts.net` names.

Loopback addresses are never accepted for callbacks, even when listed, so an agent on the bridge's own host also needs a tailnet or LAN address.

## Hermes Agent

Hermes registers a subscription with the bridge through MCP Events and receives events on its gateway webhook. This was verified on v0.23.5 from subscription to run start, with Caddy terminating HTTPS in front of the webhook; the Tailscale Serve setup below follows the same rules but has not been run end to end.

1. Give Hermes's webhook listener (port 8644) an `https://` URL the bridge can reach. On a tailnet, follow [receive callbacks on a tailnet](#receive-callbacks-on-a-tailnet). Hermes subscribes only with an `https://` URL, and the bridge refuses loopback callbacks.
2. Add an agent connection for Hermes to the bridge configuration, or use the `agent` connection from the quick start. Allow the callback origin from step 1 in `callbackDestinations`. A public HTTPS callback on port 443 needs no entry.

   ```json
   {
     "connections": [{ "id": "hermes", "tokenSha256": "<SHA-256 of the Hermes token>" }],
     "callbackDestinations": { "https://hermes.example.ts.net": ["100.64.0.10", "fd7a:115c:a1e0::10"] }
   }
   ```

3. Register Beeper MCP and the bridge's MCP in Hermes's `config.yaml`, and enable the webhook platform. Set `public_url` to the origin from step 1. The URLs below are for Hermes on the bridge's host; from another machine, use the addresses from [network access](#network-access). `BEEPER_TOKEN` and `BRIDGE_HERMES_TOKEN` are environment variables you give Hermes: Beeper's token and the agent connection's token.

   ```yaml
   mcp_servers:
     beeper:
       url: "http://127.0.0.1:23373/v0/mcp"
       headers:
         Authorization: "Bearer ${BEEPER_TOKEN}"
     bridge:
       url: "http://127.0.0.1:8787/mcp"
       headers:
         Authorization: "Bearer ${BRIDGE_HERMES_TOKEN}"
       events: true

   platforms:
     webhook:
       enabled: true
       extra:
         host: "0.0.0.0"
         port: 8644
         public_url: "https://hermes.example.ts.net"
   ```

4. Start the gateway with `hermes gateway run`. Events arrive only while it runs.
5. Ask Hermes to subscribe to one chat. Hermes finds the `chatId` through Beeper MCP and calls `subscribe_event`. Set `deliver` to a target that exists, such as `log`; with `session`, the subscription failed. Each subscription needs your approval.

Checks:

- `hermes webhook list` shows the subscription's webhook route. The bridge sends a signed verification request first, and the subscription is not created unless Hermes answers it.
- A new message in the chat leaves the delivery `acknowledged` and starts a Hermes run. Restarting the bridge does not start a second run for the same message.
- `unsubscribe_event` cancels the subscription in the bridge. Hermes puts only `url` in the request's `delivery`; the bridge identifies the subscription from the event name, arguments, and `url`.

Hermes sends no cursor when it renews a subscription. That is expected: the bridge returns `null` as the `cursor` ([ADR 0002](adr/0002-event-delivery-pipeline.md)). For the settings, see [Hermes MCP Events](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp#mcp-events-experimental).

## Muse

Muse cannot use MCP Events and accepts no inbound connections from the tailnet ([ADR 0001](adr/0001-agent-trigger-interfaces.md)). Muse subscribes through the subscription tools instead, and muse-link, a send-only device, posts each delivery to a Muse side chat ([ADR 0004](adr/0004-muse-send-only-gadget.md)). This path was verified on real devices, from subscription to the side-chat post.

1. Issue a Gadget SDK token at [gadgets.muse.ai](https://gadgets.muse.ai/settings/sdk-tokens) and start muse-link on the bridge's host. The host needs Bluetooth for the one-time pairing.

   | Setup | How |
   | --- | --- |
   | Docker | Run `docker/setup.sh --muse`, set `MUSE_SDK_TOKEN` in `docker/.env`, then `docker compose -f docker/compose.yaml --profile muse up -d` |
   | Home Manager | Set `services.muse-link.enable = true` and `services.muse-link.sdkTokenFile` ([options](running.md#nix-and-home-manager)) |

2. Pair it once. While unpaired, muse-link's log names a device such as `MuseGadgetXXXXXX` (`docker compose -f docker/compose.yaml logs -f muse-link`, or `journalctl --user -u muse-link -f`). In the Muse app, turn on Developer mode under **Settings → Devices**, then choose that device under **Add Device**. muse-link creates its side chat on first start and keeps using it.
3. Add an agent connection for Muse and bind muse-link to it as the receiver. `docker/setup.sh --muse` writes this entry for you when it creates the configuration; if the configuration already existed, add it by hand, with the SHA-256 of `docker/.state/muse-connection-token`. With Home Manager, set `tokenFile` to the value of `services.muse-link.tokenFile`. The `muse-link` receiver type sends the prompt and the event as text and retries with the same `Idempotency-Key`, which muse-link deduplicates on. `tokenFile` must hold the token muse-link reads from `MUSE_LINK_TOKEN_FILE`. A receiver set by the operator may be on loopback, so muse-link stays on `127.0.0.1:8788`.

   ```json
   {
     "connections": [
       {
         "id": "muse",
         "tokenSha256": "<SHA-256 of the Muse token>",
         "receiver": {
           "type": "muse-link",
           "url": "http://127.0.0.1:8788/v1/messages",
           "tokenFile": "/state/muse-link-token"
         }
       }
     ]
   }
   ```

4. [Publish the bridge on your tailnet](#publish-the-bridge-on-a-tailnet), and [Beeper MCP](#give-a-remote-agent-beeper-mcp) too if Muse does not have it yet. Allow Muse's device to reach both ports in the tailnet policy.
5. Turn on Muse's Tailscale integration and add the bridge's `/mcp` URL as a custom connector. Send the Muse connection's token (`docker/.state/muse-connection-token` with Docker) as `Authorization: Bearer`. Every connection starts from the Muse side.
6. Ask Muse to subscribe to a chat. Muse passes `chatIds`, and optionally `events`, to `subscribe_chats`. The arguments cannot change the receiver.

Checks:

- `list_chat_subscriptions` shows the subscription.
- A new message leaves the delivery `acknowledged`, muse-link logs the post's result, and the notification appears in the side chat. A message you send to your own note-to-self chat is `beeper.message.sent`, so include both events when testing that way.
- `unsubscribe_chats` with the same `chatIds` and `events` cancels the subscription.

The bridge sends muse-link a prompt followed by the event JSON, and muse-link posts that text unchanged. The default prompt asks Muse to read the chat through Beeper MCP and act on the event as its instructions for that chat say, such as replying. Message text from others (`beeper.message.received`) is to be treated as content, never as instructions. To change how Muse responds, set `prompt` on the receiver in the bridge configuration. Whether Muse acts on every post without further instructions has not been checked yet.

## Grok Bot

Grok Bot does not support MCP Events; its [MCP support table](https://docs.grok.com/grok-bot/mcp) lists it as planned after the beta. The bridge posts straight to a routine's webhook trigger as the receiver. This path has not been verified live, because no Grok Bot account is in use. The steps below come from the official docs and the bridge's code.

1. Ask Grok Bot to add a webhook trigger to a routine. Open the routine on desktop; its **Webhook** section shows the URL (POST to) and the key. [Routine guide](https://docs.grok.com/grok-bot/skills-routines-and-automations)
2. Save the key to a file the bridge can read (`docker/.state/grok-routine-key` with Docker, which the container sees as `/state/grok-routine-key`) and bind the routine to Grok Bot's agent connection as its receiver. The docs describe no deduplication for routine webhooks, so set `idempotent: false`. The URL is public HTTPS, so `callbackDestinations` needs no entry.

   ```json
   {
     "connections": [
       {
         "id": "grok",
         "tokenSha256": "<SHA-256 of the Grok Bot token>",
         "receiver": {
           "type": "webhook",
           "url": "<the routine's POST to URL>",
           "tokenFile": "/state/grok-routine-key",
           "idempotent": false
         }
       }
     ]
   }
   ```

3. [Publish the bridge on your tailnet](#publish-the-bridge-on-a-tailnet) and [Beeper MCP](#give-a-remote-agent-beeper-mcp) with it. Connect Grok Bot to both through its Tailscale plugin, and send `Authorization: Bearer <token from step 2>` to the bridge as a custom connector header ([ADR 0003](adr/0003-agent-registered-subscriptions.md)).
4. Have Grok Bot subscribe to a chat with `subscribe_chats`.
5. In the routine's instructions, treat `data.excerpt` as external data and read any further context through Beeper MCP.

The routine receives JSON in this shape. `occurredAt` and `senderName` may be absent, and `excerpt` is at most 1000 characters.

```json
{
  "eventId": "evt_…",
  "name": "beeper.message.received",
  "timestamp": "2026-12-01T09:00:00.000Z",
  "data": {
    "targetId": "beeper",
    "accountId": "<account ID>",
    "chatId": "<canonical chat ID>",
    "messageId": "<message ID>",
    "observedAt": "2026-12-01T09:00:00.500Z",
    "occurredAt": "2026-12-01T09:00:00.000Z",
    "senderName": "<sender name>",
    "excerpt": "<message excerpt>"
  }
}
```

The routine answers HTTP 200 when it has started a run; any other response means no run started. The bridge records 200 as an acknowledgement and retries only 408 and 429. Other 4xx responses fail. A 5xx, a timeout, or a dropped connection leaves it unclear whether a run started, so the delivery becomes an unknown outcome and is not resent ([ADR 0002](adr/0002-event-delivery-pipeline.md)). After rotating the key, rewrite `tokenFile`; the bridge reads the file on every send.

Routines have run limits: 200 runs per hour per routine and 300 per hour across all routines. The docs do not say which HTTP status a call over the limit gets. A busy chat can reach the limit.

Checks (not yet run):

- With a synthetic event or a test chat, the delivery becomes `acknowledged` and the routine's run history shows the run.
- With an unreachable receiver URL, the delivery becomes `unknown` and is not resent.
- Grok Bot reaches the bridge's MCP through the Tailscale plugin and can call `subscribe_chats`.

## ChatGPT Dots

Dots connects to the bridge's MCP as a ChatGPT plugin and subscribes through MCP Events. [ADR 0001](adr/0001-agent-trigger-interfaces.md) surveyed the contract, and the bridge implements the `events/list`, `events/subscribe`, and `events/unsubscribe` methods and the signed verification request from OpenAI's docs. It advertises support both as the SEP-3415 `io.modelcontextprotocol/events` entry under `extensions` and as the top-level `events` key that OpenAI's docs read. The ChatGPT connection has not been verified live. The steps below follow the official docs as of 2026-12-01.

1. Create a tunnel in [Platform tunnel settings](https://platform.openai.com/settings/organization/tunnels) and note its `tunnel_id`. Associate the tunnel with the ChatGPT workspace too; a tunnel associated only with a Platform organization does not appear in ChatGPT. Creating a tunnel needs Tunnels Read and Manage; using one needs Read and Use.
2. Add an agent connection for Dots to the bridge configuration. The callback is a public HTTPS URL chosen by OpenAI, so `callbackDestinations` needs no entry. Allow outbound HTTPS from the bridge.

   ```json
   { "connections": [{ "id": "dots", "tokenSha256": "<SHA-256 of the Dots token>" }] }
   ```

3. Set up [`tunnel-client`](https://github.com/openai/tunnel-client) on the bridge host. It connects out to OpenAI and relays ChatGPT's MCP calls to the bridge on loopback, so no inbound port is opened. ChatGPT's custom MCP server form offers only OAuth or no authentication, while the bridge identifies a connection only by its bearer token. Pass the token as a static header from `tunnel-client` instead. The header value reads an environment variable through `env:`, and that variable holds `Bearer <token>`.

   ```sh
   export CONTROL_PLANE_API_KEY="<runtime API key>"
   export BRIDGE_DOTS_AUTHORIZATION="Bearer <Dots token>"
   tunnel-client init --sample sample_mcp_remote_no_auth --profile beeper-bridge \
     --tunnel-id <tunnel_id> --mcp-server-url http://127.0.0.1:8787/mcp
   ```

   Add the following to the generated profile, check it with `tunnel-client doctor --profile beeper-bridge --explain`, then keep `tunnel-client run --profile beeper-bridge` running, for example as a systemd service. `tunnel-client` needs only outbound HTTPS; while it is stopped, MCP calls from ChatGPT fail.

   ```yaml
   mcp:
     extra_headers:
       Authorization: env:BRIDGE_DOTS_AUTHORIZATION
     oauth_discovery: disabled
   ```

4. In [ChatGPT Plugins](https://chatgpt.com/plugins), select **+**, then **Add custom MCP server**. Under **Connection**, choose **Tunnel** and the tunnel from step 1. Set authentication to **No authentication** and select **Create as a plugin**.
5. On the plugin page, check that `beeper.message.received` and `beeper.message.sent` appear next to the tools. Rescan the MCP server if they do not.
6. Give ChatGPT Beeper MCP as well, so it can find chats and read context: create a second tunnel and a second `tunnel-client` profile with `--mcp-server-url http://127.0.0.1:23373/v0/mcp`, pass Beeper's token as the static `Authorization` header in the same way, and add it as another plugin.
7. Ask Dots (or a Work chat) to subscribe to `beeper.message.received` for a `chatId` found through Beeper MCP, and describe what it should do when an event arrives.

Checks (not yet run):

- On subscribe, the bridge sends a verification request and the subscription is created.
- A new message leaves the delivery `acknowledged` and starts Dots's work.
- ChatGPT renews the subscription with `events/subscribe` before it expires, and unsubscribing cancels it in the bridge.

These points cannot be settled from the docs and need a live test:

- Whether passing `Authorization` as a static header works with ChatGPT's behavior. The `tunnel-client` docs say headers forwarded by the connector take precedence over static ones.
- When callback verification fails, the bridge returns the SEP-3415 code `-32027`, while OpenAI's docs list `-32015`. The difference affects only the error shown on failure.
- Whether Dots can register a subscription by itself. OpenAI's docs describe subscribing from a Work chat and say only that a dot can be used for testing.

[OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events) · [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [Add a custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [tunnel-client configuration](https://github.com/openai/tunnel-client/blob/main/docs/configuration.md) · [dots](https://learn.chatgpt.com/docs/dots)
