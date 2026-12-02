# アーキテクチャ

[English](../architecture.md)

Bridge は選んだ Beeper の会話を監視し、新着メッセージを AI エージェント向けのイベントに変換します。Beeper からは読むだけで、送信はしません。会話の検索、文脈の取得、返信は、エージェントが標準の Beeper MCP で行います。

## 全体像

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

購読の方法は2通り、配信の方法は3通りあります。

| エージェント | 購読の方法 | 配信の経路 |
| --- | --- | --- |
| Hermes Agent、ChatGPT Dots | MCP Events（`events/subscribe`） | エージェントが登録した署名付きコールバック |
| Muse | MCP のツール（`subscribe_chats`） | muse-link が Muse のサイドチャットに投稿 |
| Grok Bot | MCP のツール（`subscribe_chats`） | 運用者が接続に紐付けた Webhook の受信先 |

エージェントごとの設定とネットワークの到達性は[エージェントとの接続](integrations.md)にあります。

## Bridge の内部構成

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

- **MCP サーバー:** エージェントの接続ごとに専用の bearer トークンで認証し、SHA-256 のダイジェストで照合します。MCP Events はすべての接続で使えます。購読用のツールは、運用者が受信先を紐付けた接続にだけ表示します（[ADR 0003](adr/0003-agent-registered-subscriptions.md)）。
- **Beeper の監視:** WebSocket は起床の合図にだけ使います。メッセージ本体は HTTP で読み、前回の安定したメッセージ ID まで遡るので、再接続しても取りこぼしを回収できます。これとは別に、60 秒ごとに全体を照合します。
- **配信:** 1 秒ごとに、送信時刻を迎えた配信を送ります。MCP Events の配信はエージェントが登録したコールバックへ、それ以外は運用者の設定にある受信先へ送ります。

## メッセージの流れ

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

購読には正規のチャット ID を保存します。WebSocket の絞り込みとメッセージの照合を、同じ形式の ID で比較するためです。購読より古いメッセージで実行が始まることはありません。

## 配信の状態

配信は購読ごとに作ります。同じ会話を2つのエージェントが購読していても、成功と失敗はそれぞれ独立します（[ADR 0002](adr/0002-event-delivery-pipeline.md)）。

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

- **再送する場合:** 408 と 429 は常に再送します。通信エラーと 5xx は、`idempotent: true` を設定した受信先（`Idempotency-Key` で重複を除く受信先）にだけ再送します。
- **unknown:** 重複を除けない受信先に届いた可能性がある状態です。二重に実行させないため、bridge はそこで再送をやめます。
- **acknowledged:** 受信先がイベントを受け付けた状態です。エージェントが処理を終えたかどうかは bridge では扱いません。

## 保存するデータ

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

コールバックの署名用シークレットは credential key で暗号化して保存します。エラーの記録には URL、トークン、応答本文を残しません。

## 信頼の境界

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

- エージェントが選べるのは、受け取る会話とイベントの種類だけです。配信先と使う認証情報は運用者が決めます。
- クライアントが指定するコールバック URL は、公開された HTTPS の 443 番か、運用者がアドレスを固定して登録したオリジンでなければなりません。loopback と link-local は、クライアントのコールバックには使えません。
- 運用者の設定に書いた受信先の URL は、そのまま信頼します。そのため muse-link を bridge と同じホストの loopback に置けます。

## muse-link

Muse は Webhook を受け取れないので、muse-link が公式の Gadget SDK で作った Muse のガジェットとして中継します。コマンドを1つも登録しないので、できるのは自分のサイドチャットへの投稿だけです（[ADR 0004](adr/0004-muse-send-only-gadget.md)）。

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

ペアリングが済めば Bluetooth は不要です。muse-link はデバイストークンを更新しながら外向きの接続を保つだけなので、コンテナや systemd のユーザーサービスとして GUI なしで動きます。

## 配置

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

すべてのサービスは loopback で待ち受けます。外に出すのは MCP のエンドポイントだけで、たとえば Tailscale Serve で公開し、どのエージェントが届くかは tailnet の ACL で決めます。本番では、公開イメージを Docker Compose で動かすか（[Docker](running.md#docker)）、Nix のパッケージと Home Manager のモジュールを使います（[Nix と Home Manager で動かす](running.md#nix-と-home-manager-で動かす)）。開発用には、Beeper Server と Hermes も含めた別の Compose 構成があります（[開発環境](dev-environment.md)）。
