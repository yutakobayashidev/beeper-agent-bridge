# Architecture

[日本語](ja/architecture.md)

The bridge watches selected Beeper chats and turns new messages into events for AI agents. It reads Beeper; it never sends. Agents find chats, read context, and reply through the standard Beeper MCP.

## System context

```mermaid
flowchart LR
  agent["AI agent<br/>Hermes Agent, Muse,<br/>Grok Bot, ChatGPT Dots"]

  subgraph host["Beeper host"]
    beepermcp["Beeper MCP"]
    beeper["Beeper Desktop or Server<br/>Desktop API"]
    beepermcp --- beeper
  end

  bridge["beeper-agent-bridge<br/>/mcp"]
  db[("SQLite")]

  subgraph receivers["Delivery paths"]
    callback["MCP Events callback<br/>(signed, agent-registered)"]
    webhook["Webhook receiver<br/>(operator-bound)"]
    muselink["muse-link → Muse cloud<br/>(side chat)"]
  end

  agent -- "1 find chats" --> beepermcp
  agent -- "2 subscribe" --> bridge
  bridge -- "3 watch" --> beeper
  bridge --- db
  bridge -- "4 deliver" --> receivers
  receivers -- "5 start a run" --> agent
  agent -. "6 read context, reply" .-> beepermcp
```

There are two ways to subscribe and three ways to deliver.

| Agent | Subscribes with | Receives through |
| --- | --- | --- |
| Hermes Agent, ChatGPT Dots | MCP Events (`events/subscribe`) | A signed callback the agent registered |
| Muse | MCP tools (`subscribe_chats`) | muse-link, which posts to a Muse side chat |
| Grok Bot | MCP tools (`subscribe_chats`) | The webhook receiver the operator bound to the connection |

See [agent integrations](integrations.md) for per-agent setup and network reachability.

## Inside the bridge

```mermaid
flowchart TB
  subgraph mcp["MCP server (bridge/src/mcp)"]
    auth["Bearer token → connection"]
    events["events/* (bridge/src/mcp-events)"]
    tools["subscribe_chats etc. (bridge/src/subscriptions)"]
  end

  subgraph watch["Beeper listener (bridge/src/beeper)"]
    adapter["Adapter<br/>HTTP + WebSocket"]
    listener["Reconciler<br/>checkpoints, dedup"]
  end

  subgraph deliver["Delivery (bridge/src/delivery, bridge/src/mcp-events)"]
    enqueue["enqueueMessageEvent"]
    mcpDeliver["deliverMcpEvents"]
    receiverDeliver["deliverToReceivers"]
    sender["Webhook sender<br/>DNS pinning, no redirects"]
  end

  db[("SQLite<br/>(bridge/src/storage)")]

  auth --> events & tools
  events & tools -- "subscriptions" --> db
  db -- "watched chat set" --> listener
  listener <--> adapter
  listener --> enqueue --> db
  db -- "due deliveries" --> mcpDeliver & receiverDeliver
  mcpDeliver & receiverDeliver --> sender
```

- **MCP server.** Each agent connection authenticates with its own bearer token, matched by SHA-256 digest. MCP Events is available to every connection. The chat tools appear only for connections the operator bound to a receiver ([ADR 0003](adr/0003-agent-registered-subscriptions.md)).
- **Beeper listener.** The WebSocket is only a wake-up signal. Messages come from HTTP reads, which scan back to the last stable message ID, so a reconnect catches up on what it missed. A full reconcile also runs every 60 seconds.
- **Delivery.** A 1-second loop sends due deliveries. MCP Events deliveries go to the callback the agent registered. Other deliveries go to the receiver in the operator configuration.

## Message flow

```mermaid
sequenceDiagram
  autonumber
  participant A as Agent
  participant BM as Beeper MCP
  participant BR as Bridge
  participant BD as Beeper Desktop API
  participant R as Receiver

  A->>BM: search chats
  BM-->>A: chatId (local ID such as 330)
  A->>BR: subscribe (chatIds, event name)
  BR->>BD: GET /v1/chats/{id}
  BD-->>BR: canonical chat ID
  BR->>BR: store subscription
  BR->>BD: WebSocket subscriptions.set

  Note over BD: a new message arrives
  BD-->>BR: message.upserted
  BR->>BD: GET /v1/chats/{id}/messages
  BR->>BR: one transaction: record message,<br/>queue deliveries, advance checkpoint
  BR->>R: POST event (same event ID on every retry)
  R-->>BR: 2xx
  R->>A: start a run
  A->>BM: read context, reply
```

Subscriptions store canonical chat IDs, so the WebSocket filter and message matching compare one form. A message older than the subscription never starts a run.

## Delivery states

Each delivery belongs to one subscription, so two agents watching the same chat fail or succeed independently ([ADR 0002](adr/0002-event-delivery-pipeline.md)).

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> acknowledged: 2xx
  queued --> queued: retryable failure, backoff (up to 8 attempts)
  queued --> failed: rejected, never sent, attempts exhausted, or subscription ended
  queued --> unknown: outcome uncertain and the receiver is not idempotent
  acknowledged --> [*]
  failed --> [*]
  unknown --> [*]
```

- **Retryable:** 408 and 429 always. Transport errors and 5xx only for a receiver configured with `idempotent: true`, which deduplicates on `Idempotency-Key`.
- **Unknown:** the request may have reached a receiver that cannot deduplicate. The bridge stops instead of risking a second run.
- **Acknowledged** means the receiver accepted the event. Whether the agent finished its work is outside the bridge.

## Storage

```mermaid
erDiagram
  subscriptions ||--o{ deliveries : "queues"
  subscriptions ||--o| mcp_event_callbacks : "MCP Events only"
  chat_checkpoints ||--o{ seen_messages : "per chat"

  subscriptions {
    text id PK
    text connection_id
    text event_name
    text chat_ids_json
    int expires_at
    int cancelled_at
  }
  deliveries {
    text id PK
    text subscription_id FK
    text event_id
    text status
    int attempts
    int next_attempt_at
  }
  mcp_event_callbacks {
    text subscription_id PK
    text callback_url
    text secret_ciphertext
  }
  chat_checkpoints {
    text target_id PK
    text chat_id PK
    text cursor
    text anchor_message_id
  }
  seen_messages {
    text target_id PK
    text chat_id PK
    text message_id PK
  }
```

Callback signing secrets are encrypted with the credential key. Error records never hold URLs, tokens, or response bodies.

## Trust boundaries

```mermaid
flowchart LR
  subgraph op["Operator configuration (trusted)"]
    conn["connections:<br/>token digest + receiver"]
    dest["callbackDestinations:<br/>private origins pinned to IPs"]
  end
  subgraph client["Agent input (untrusted)"]
    chats["chatIds, event names"]
    cb["MCP Events callback URL"]
  end
  conn --> recv["Receiver URL<br/>may be loopback"]
  cb --> check{"public HTTPS:443<br/>or listed origin + pinned IP?"}
  dest --> check
  check -- yes --> send["send"]
  check -- no --> reject["CallbackEndpointError"]
```

- An agent chooses only which chats and events to receive. Where events go and with which credentials is fixed by the operator.
- A callback URL supplied by a client must be public HTTPS on port 443, or an origin the operator listed with its pinned addresses. Loopback and link-local are never allowed for client callbacks.
- Receiver URLs from the operator configuration are trusted as written, so muse-link can sit on loopback next to the bridge.

## muse-link

Muse cannot receive webhooks, so muse-link acts as a Muse gadget built on the official Gadget SDK. It registers no commands; it can only post into its side chat ([ADR 0004](adr/0004-muse-send-only-gadget.md)).

```mermaid
sequenceDiagram
  participant BR as Bridge
  participant ML as muse-link
  participant H as Muse cloud
  participant M as Muse

  Note over ML,M: once: Bluetooth pairing hands over device tokens
  ML->>H: Noise link, register with no commands
  BR->>ML: POST /v1/messages (Bearer, Idempotency-Key)
  ML->>ML: record key, ignore duplicates
  ML->>H: send to side chat
  H->>M: message in the side chat
```

After pairing, muse-link needs no Bluetooth: it refreshes its device token and keeps an outbound connection, so it runs headless in a container or a systemd user service.

## Deployment

```mermaid
flowchart LR
  subgraph tailnet["Tailnet"]
    agentvm["Agent<br/>(for example the Muse VM)"]
    subgraph server["Server"]
      serve["Tailscale Serve<br/>HTTPS"]
      bridge["bridge<br/>127.0.0.1:8787"]
      muselink["muse-link<br/>127.0.0.1:8788"]
      beeper["Beeper Server<br/>127.0.0.1:23373"]
    end
  end
  agentvm -- "HTTPS /mcp" --> serve --> bridge
  bridge --> beeper
  bridge --> muselink
```

Everything listens on loopback. Only the MCP endpoint is exposed, for example through Tailscale Serve, and the tailnet ACL decides which agents can reach it. In production, run the published images with Docker Compose ([Docker](running.md#docker)) or the Nix package and Home Manager module ([Nix and Home Manager](running.md#nix-and-home-manager)). For development, a separate Compose stack also runs Beeper Server and Hermes ([development environment](dev-environment.md)).
