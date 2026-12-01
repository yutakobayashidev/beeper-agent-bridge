# 起動と設定

[日本語トップ](README.md) · [English](../running.md)

Bridge は Beeper の Desktop API に接続し、`/mcp` で MCP Events を提供します。Beeper と同じホストで動かし、Desktop API はループバックのまま使います。

```sh
BRIDGE_CONFIG_FILE=/etc/beeper-agent-bridge/config.json \
BRIDGE_DB_PATH=/var/lib/beeper-agent-bridge/bridge.sqlite \
BRIDGE_CREDENTIAL_KEY_FILE=/run/secrets/bridge-credential-key \
BEEPER_TOKEN="$(cat /run/secrets/beeper-token)" \
pnpm start
```

## 環境変数

| 変数 | 内容 |
| --- | --- |
| `BRIDGE_CONFIG_FILE` | 運用者の設定ファイル（JSON）。下の「設定ファイル」を参照 |
| `BRIDGE_DB_PATH` | SQLite の絶対パス。購読、配信、チェックポイントを保存する |
| `BRIDGE_CREDENTIAL_KEY_FILE` | コールバックの署名鍵を暗号化する鍵。32 バイトの乱数を base64 で書いたファイル |
| `BRIDGE_LISTEN` | 待ち受けるアドレス。既定は `127.0.0.1:8787` |
| `BEEPER_API_URL` | Desktop API の URL。既定は `http://127.0.0.1:23373` |
| `BEEPER_TOKEN` | Desktop API のトークン |
| `BEEPER_HOST_ID` | チェックポイントとイベントに記録する Beeper ホストの名前。既定は `beeper` |

暗号化の鍵は `head -c 32 /dev/urandom | base64` で作れます。鍵を作り直すと、保存済みの購読の署名鍵を復号できなくなります。

## 設定ファイル

```json
{
  "connections": [
    { "id": "hermes", "tokenSha256": "<トークンの SHA-256（16 進小文字）>" },
    {
      "id": "muse",
      "tokenSha256": "<トークンの SHA-256>",
      "receiver": { "type": "webhook", "url": "http://muse-link:8788/v1/messages", "tokenFile": "/run/bridge/muse-link-token", "idempotent": true }
    }
  ],
  "callbackDestinations": { "http://hermes:8644": ["172.20.0.3"] }
}
```

`connections` はエージェント接続の一覧です。エージェントは `Authorization: Bearer <トークン>` で接続し、bridge はトークンのハッシュから接続を特定します。購読は接続ごとに分かれ、ほかの接続の購読は更新も解除もできません。トークンのハッシュは `printf %s "$TOKEN" | sha256sum` で求めます。

`receiver` は、MCP Events を使わないエージェントの通知の届け先です（[ADR 0003](adr/0003-agent-registered-subscriptions.md)）。この接続には、購読を登録するツール（`subscribe_chats`、`unsubscribe_chats`、`list_chat_subscriptions`）が出ます。ツールの引数で選べるのは会話とイベントの種類だけで、届け先は変えられません。bridge はイベントの JSON を、`tokenFile` の bearer トークンと、イベント ID を値にした `Idempotency-Key` を付けて送ります。`idempotent` は、受け手が `Idempotency-Key` で重複を弾けるかを表します。`true` なら一時的な失敗のあとに同じキーで再試行し、`false` なら結果が分からない送信を `unknown` にして再送しません（[ADR 0002](adr/0002-event-delivery-pipeline.md)）。

`callbackDestinations` は、プライベートなネットワーク上のコールバック先を許可する一覧です。オリジンごとに、DNS が返すべき IP アドレスを固定します。Tailscale、RFC 1918、IPv6 のユニークローカルのアドレスだけを指定でき、ループバックとリンクローカルは指定しても拒否します。一覧にあるオリジンには HTTP と 443 以外のポートも使えます。一覧にないコールバックは、公開アドレスの HTTPS（443）に限ります。`receiver` の URL にも同じ制限がかかります。

## MCP Events の互換性

Bridge は SEP-3415 の `io.modelcontextprotocol/events` 拡張として対応を表明し、試作仕様を読むクライアント向けにトップレベルの `events` も併記します。エラーコードは SEP-3415 の番号（解除対象がない場合は `-32023`、コールバックの検証失敗は `-32027`）を使います。履歴の再生には対応しないため、配信と購読の応答の `cursor` は常に `null` です。
