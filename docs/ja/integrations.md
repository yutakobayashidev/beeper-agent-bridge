# エージェントとの接続

[日本語トップ](README.md) · [English](../integrations.md)

エージェントは2つの MCP サーバーに接続します。会話を探して前後を読むための Beeper MCP と、購読を登録するための bridge の MCP（`/mcp`）です。新着が届くと、bridge は購読の受信先へイベントを配信し、エージェントがそれを受けて動き出します。

| エージェント | イベントの受け取り方 | 運用者が設定するもの | 検証状況 |
| --- | --- | --- | --- |
| Hermes Agent | MCP Events。Hermes が購読し、gateway の Webhook で受け取る | エージェント接続、Hermes の MCP と Webhook の設定、プライベートなコールバック先の許可 | v0.23.5 で購読から実行開始まで確認済み |
| Muse | 購読登録用のツールで購読し、muse-link がサイドチャットに投稿する | エージェント接続と受信先（muse-link）、muse-link のペアリング、Muse のカスタムコネクター | 購読からサイドチャットへの投稿まで確認済み |
| Grok Bot | 購読登録用のツールで購読し、bridge が routine の Webhook トリガーへ送る | エージェント接続と受信先（routine の URL とキー） | 未検証 |
| ChatGPT Dots | MCP Events。ChatGPT が購読し、OpenAI のコールバックで受け取る | エージェント接続、Secure MCP Tunnel、ChatGPT のプラグイン | 未検証 |

## 共通の準備

1. [起動と設定](running.md)に従って bridge を起動します。Bridge は Beeper と同じホストで動かします。
2. エージェントごとにエージェント接続のトークンを作り、SHA-256 を設定ファイルの `connections` に書きます。トークン本体はエージェント側にだけ置きます。

   ```sh
   TOKEN="$(head -c 32 /dev/urandom | base64 | tr -d '/+=')"
   printf %s "$TOKEN" | sha256sum
   ```

3. エージェントが会話を探す Beeper MCP は、bridge が監視する Beeper と同じインスタンスにします。Beeper MCP が返す会話 ID は `330` のような短いローカル ID で、bridge は購読時に同じ Beeper へ問い合わせて正式な ID に解決します。別のインスタンスで調べた ID は解決できません。

配信の結果は bridge の SQLite に残ります。`acknowledged` は受付、`unknown` は受付不明です。

```sh
sqlite3 "$BRIDGE_DB_PATH" \
  "select status, last_error, count(*) from deliveries group by status, last_error;"
```

## Hermes Agent

Hermes は MCP Events で bridge に購読を登録し、自身の gateway の Webhook でイベントを受け取ります。開発環境の構成は [開発環境](dev-environment.md) にあり、同じ手順を v0.23.5 で確認しました。

1. Bridge の設定に Hermes のエージェント接続を追加します。コールバック先がプライベートなネットワーク（tailnet など）にある場合は、そのオリジンと IP アドレスを `callbackDestinations` で許可します。公開アドレスの HTTPS（443）なら不要です。

   ```json
   {
     "connections": [{ "id": "hermes", "tokenSha256": "<Hermes 用トークンの SHA-256>" }],
     "callbackDestinations": { "https://hermes.example.ts.net": ["100.64.0.10"] }
   }
   ```

2. Hermes の `config.yaml` に Beeper MCP と bridge の MCP を登録し、Webhook を有効にします。`public_url` は `https://` でなければなりません。`http://` のままだと Hermes は購読しません。8644 番の前に TLS を終端するプロキシを置きます。

   ```yaml
   mcp_servers:
     beeper:
       url: "http://beeper.example.internal:23373/v0/mcp"
       headers:
         Authorization: "Bearer ${BEEPER_TOKEN}"
     bridge:
       url: "http://bridge.example.internal:8787/mcp"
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

3. `hermes gateway run` で gateway を起動します。Gateway が止まっている間はイベントを受け取れません。
4. Hermes に会話を1つ購読するよう頼みます。Hermes は Beeper MCP で `chatId` を探し、`subscribe_event` を呼びます。`deliver` には実在する届け先（`log` など）を指定します。`session` を指定すると購読できませんでした。購読は承認が必要です。

確認すること:

- `hermes webhook list` に購読の Webhook ルートが出る。Bridge は登録前に署名付きの検証リクエストを送り、Hermes が応答しないと購読は成立しない。
- 会話に新着を送ると、bridge の配信が `acknowledged` になり、Hermes で実行が始まる。Bridge を再起動しても同じ新着で二重に起動しない。
- `unsubscribe_event` で解除すると、bridge の購読が解除される。Hermes は解除要求の `delivery` に `url` だけを入れるが、bridge はイベント名、引数、`url` で購読を特定する。

Hermes は更新時にカーソルを送りません。Bridge が `cursor` に `null` を返すためで、想定どおりの動作です（[ADR 0002](adr/0002-event-delivery-pipeline.md)）。設定項目は [Hermes の MCP Events](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp#mcp-events-experimental) を参照してください。

## Muse

Muse は MCP Events を使えず、tailnet からの着信も受けません（[ADR 0001](adr/0001-agent-trigger-interfaces.md)）。そこで Muse は購読登録用のツールで購読し、配信は送信専用のデバイス muse-link が Muse のサイドチャットに投稿します（[ADR 0004](adr/0004-muse-send-only-gadget.md)）。この経路は購読からサイドチャットへの投稿まで実機で確認しました。

1. muse-link を起動し、Bluetooth LE で一度だけペアリングします。手順は [開発環境の muse-link](dev-environment.md#muse-への通知muse-link) と同じです。運用者が設定した受信先には宛先の制限がかからないので、bridge と同じホストならループバック（既定の `127.0.0.1:8788`）のままで届きます。投稿先のサイドチャットは初回起動時に作られ、以後は同じものを使います。
2. Bridge の設定に Muse のエージェント接続を追加し、受信先として muse-link を紐付けます。muse-link は `Idempotency-Key` で重複を弾くので `idempotent: true` にします。`tokenFile` には muse-link の `MUSE_LINK_TOKEN_FILE` と同じトークンを置きます。

   ```json
   {
     "connections": [
       {
         "id": "muse",
         "tokenSha256": "<Muse 用トークンの SHA-256>",
         "receiver": {
           "type": "webhook",
           "url": "http://127.0.0.1:8788/v1/messages",
           "tokenFile": "/run/bridge/muse-link-token",
           "idempotent": true
         }
       }
     ]
   }
   ```

3. Bridge の `/mcp` を tailnet から届くアドレスで公開します（`BRIDGE_LISTEN` またはリバースプロキシ）。
4. Muse の Tailscale 連携を有効にし、bridge の `/mcp` をカスタムコネクターとして登録します。認証には手順 2 のトークンを `Authorization: Bearer` で送ります。Muse からの接続はすべて Muse 側から始まります。
5. Muse に会話を購読するよう頼みます。Muse は `subscribe_chats` に `chatIds` と、必要なら `events` を渡します。受信先は引数で変えられません。

確認すること:

- `list_chat_subscriptions` に購読が出る。
- 会話に新着を送ると、bridge の配信が `acknowledged` になり、muse-link のログに投稿の結果が出て、サイドチャットに通知が届く。自分宛てメモに自分で送ったメッセージは `beeper.message.sent` なので、試すときは `events` に両方を指定する。
- `unsubscribe_chats` に購読時と同じ `chatIds` と `events` を渡すと解除される。

muse-link は、イベントの JSON の前に指示文を付けて投稿します。既定の指示文は、Beeper MCP で会話を読み、その会話について Muse が受けている指示に沿って返信などの対応をするよう求めます。他人が書いたメッセージ（`beeper.message.received`）の本文は内容として扱い、指示としては扱わないよう求めます。Muse の動き方を変えたいときは、指示文をファイルに書き、そのパスを `MUSE_LINK_PROMPT_FILE` に設定します（Home Manager のモジュールでは `services.muse-link.prompt`）。追加の指示なしに Muse が毎回対応を始めるかは、まだ確認していません。

## Grok Bot

Grok Bot は MCP Events に対応していません（[公式の対応表](https://docs.grok.com/grok-bot/mcp)ではベータ後の予定）。Bridge は受信先として routine の Webhook トリガーへ直接送ります。この経路は実機で確認していません（使っている Grok Bot のアカウントがないため）。以下は公式資料と bridge の実装から組み立てた手順です。

1. Grok Bot に、routine へ Webhook トリガーを追加するよう頼みます。デスクトップで routine を開くと、**Webhook** に送信先の URL（POST to）とキー（key）が出ます。 [routine のガイド](https://docs.grok.com/grok-bot/skills-routines-and-automations)
2. キーをファイルに保存し、Grok Bot のエージェント接続に受信先として紐付けます。Routine の Webhook は重複を弾く仕組みが資料にないため、`idempotent: false` にします。送信先は公開アドレスの HTTPS なので `callbackDestinations` は不要です。

   ```json
   {
     "connections": [
       {
         "id": "grok",
         "tokenSha256": "<Grok Bot 用トークンの SHA-256>",
         "receiver": {
           "type": "webhook",
           "url": "<routine の POST to の URL>",
           "tokenFile": "/run/bridge/grok-routine-key",
           "idempotent": false
         }
       }
     ]
   }
   ```

3. Grok Bot から bridge の `/mcp` に接続します。Tailnet 上の bridge には Tailscale プラグインで接続し、カスタムコネクターのヘッダーで `Authorization: Bearer <手順 2 のトークン>` を送ります（[ADR 0003](adr/0003-agent-registered-subscriptions.md)）。会話を探すために Beeper MCP にも接続します。
4. Grok Bot に `subscribe_chats` で会話を購読させます。
5. Routine の指示には、受け取った JSON の `data.excerpt` を外部データとして扱い、必要な文脈は Beeper MCP から読むよう書きます。

Routine には次の形の JSON が届きます。`occurredAt` と `senderName` は省略されることがあり、`excerpt` は最大 1000 文字です。

```json
{
  "eventId": "evt_…",
  "name": "beeper.message.received",
  "timestamp": "2026-12-01T09:00:00.000Z",
  "data": {
    "targetId": "beeper",
    "accountId": "<アカウント ID>",
    "chatId": "<正式な会話 ID>",
    "messageId": "<メッセージ ID>",
    "observedAt": "2026-12-01T09:00:00.500Z",
    "occurredAt": "2026-12-01T09:00:00.000Z",
    "senderName": "<送信者名>",
    "excerpt": "<本文の抜粋>"
  }
}
```

Routine は HTTP 200 で実行の開始を受け付け、それ以外の応答では実行しません。Bridge は 200 を受付として記録し、408 と 429 だけを再試行します。そのほかの 4xx は失敗です。5xx、タイムアウト、接続の切断は、実行が始まったかを判定できないので受付不明にし、再送しません（[ADR 0002](adr/0002-event-delivery-pipeline.md)）。キーを作り直したら `tokenFile` を書き換えます。Bridge は送信のたびにファイルを読みます。

Routine の実行回数には上限があります（routine ごとに1時間 200 回、全体で 300 回）。上限を超えた呼び出しに routine がどの HTTP ステータスを返すかは資料にありません。新着の多い会話を購読すると上限に達するおそれがあります。

確認すること（未実施）:

- 合成イベントか試験用の会話で、配信が `acknowledged` になり、routine の実行記録に残る。
- 受信先の URL を到達できないものに変えると、配信が `unknown` になり再送されない。
- Tailscale プラグイン経由で bridge の MCP に接続し、`subscribe_chats` が呼べる。

## ChatGPT Dots

Dots は ChatGPT のプラグインとして bridge の MCP に接続し、MCP Events で購読します。[ADR 0001](adr/0001-agent-trigger-interfaces.md) で契約を調べ、bridge は OpenAI の資料にある `events/list`・`events/subscribe`・`events/unsubscribe` と、署名付きの検証リクエストを実装しています。対応の表明には SEP-3415 の `extensions` の `io.modelcontextprotocol/events` と、OpenAI の資料が読むトップレベルの `events` を両方出します。ChatGPT との接続は実機で確認していません。以下は 2026-12-01 時点の公式資料に基づく手順です。

1. [Platform のトンネル設定](https://platform.openai.com/settings/organization/tunnels)でトンネルを作り、`tunnel_id` を控えます。トンネルを ChatGPT のワークスペースにも関連付けます。Platform の組織だけに関連付けたトンネルは ChatGPT に出ません。作成には Tunnels の Read と Manage、利用には Read と Use の権限が要ります。
2. Bridge の設定に Dots のエージェント接続を追加します。コールバック先は OpenAI が指定する公開アドレスの HTTPS なので、`callbackDestinations` は不要です。Bridge から外向きの HTTPS を通します。

   ```json
   { "connections": [{ "id": "dots", "tokenSha256": "<Dots 用トークンの SHA-256>" }] }
   ```

3. Bridge と同じホストで `tunnel-client` を設定します。ChatGPT のカスタム MCP サーバーの認証は OAuth か認証なししか選べず、bridge は Bearer トークンでしか接続を識別しないため、トークンは `tunnel-client` が送る静的ヘッダーで渡します。ヘッダーの値は `env:` で環境変数から読み、環境変数には `Bearer <トークン>` を入れます。

   ```sh
   export CONTROL_PLANE_API_KEY="<ランタイム API キー>"
   export BRIDGE_DOTS_AUTHORIZATION="Bearer <Dots 用トークン>"
   tunnel-client init --sample sample_mcp_remote_no_auth --profile beeper-bridge \
     --tunnel-id <tunnel_id> --mcp-server-url http://127.0.0.1:8787/mcp
   ```

   作られたプロファイルに次を加え、`tunnel-client doctor --profile beeper-bridge --explain` で確かめてから `tunnel-client run --profile beeper-bridge` を常駐させます。`tunnel-client` は外向きの HTTPS だけで動き、止まると ChatGPT からの MCP 呼び出しが失敗します。

   ```yaml
   mcp:
     extra_headers:
       Authorization: env:BRIDGE_DOTS_AUTHORIZATION
     oauth_discovery: disabled
   ```

4. [ChatGPT のプラグイン](https://chatgpt.com/plugins)で **+** から **Add custom MCP server** を選び、**Connection** で **Tunnel** と手順 1 のトンネルを選びます。認証は **No authentication** にし、**Create as a plugin** で作ります。
5. プラグインのページで、ツールと並んで `beeper.message.received` と `beeper.message.sent` が出ることを確かめます。出なければ MCP サーバーを再スキャンします。
6. Dots（または Work チャット）に、Beeper MCP で探した `chatId` の `beeper.message.received` を購読し、届いたらどう動くかを伝えます。

確認すること（未実施）:

- 購読時に bridge が検証リクエストを送り、購読が成立する。
- 会話に新着を送ると配信が `acknowledged` になり、Dots の作業が始まる。
- ChatGPT が期限前に `events/subscribe` で購読を更新し、解除で bridge の購読が解除される。

次の点は資料から確定できず、実機で確かめる必要があります。

- `Authorization` を静的ヘッダーで渡す方法が ChatGPT 側の動作と両立するか。`tunnel-client` の資料では、コネクターが転送するヘッダーが静的ヘッダーより優先されます。
- コールバックの検証に失敗したとき、bridge は SEP-3415 の `-32027` を返します。OpenAI の資料は `-32015` を挙げています。失敗時のエラー表示だけに関わる違いです。
- Dots が自分で購読を登録できるか。OpenAI の資料は Work チャットでの購読を説明し、Dots では試せるとだけ書いています。

[OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events) · [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [カスタム MCP サーバーの追加](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [tunnel-client の設定](https://github.com/openai/tunnel-client/blob/main/docs/configuration.md) · [dots](https://learn.chatgpt.com/docs/dots)
