# エージェントとの接続

[日本語トップ](README.md) · [English](../integrations.md)

会話の検索と文脈の取得には Beeper MCP に接続します。新着による起動には、bridge からエージェント側の受信先へイベントを送ります。

| エージェント | イベントの受け取り方 | 接続経路 |
| --- | --- | --- |
| ChatGPT Dots | MCP Events で購読し、署名付き Webhook を受け取る | OpenAI Secure MCP Tunnel。Bridge からコールバック先へ HTTPS で送信できること |
| Hermes Agent | Bridge の MCP 設定に `events: true` を指定し、Hermes gateway で受け取る | Bridge が HTTPS コールバックへ到達できること。Tailnet 内なら許可するオリジンと IP を明示 |
| Muse | 独自の receiver が Webhook を受け、Gadget SDK の経路で選んだサイドチャットに届ける | Tailnet。実際に動く receiver やコネクターから到達できること |
| Grok bot（追加例） | Receiver がイベントを Grok routine の Webhook に変換する想定 | Tailnet。Receiver からホスト型 routine への呼び出しは外向き |

## Dots

[OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) 経由で bridge をプラグインに接続します。Dots に対象の `chatId` で `beeper.message.received` を購読するよう依頼します。イベントの検出、コールバック検証、実際の新着、購読解除までを確認します。会話の前後を読む必要がある場合は、Beeper MCP にも別途接続します。 [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events)

## Hermes Agent

Gateway で Webhook を有効にし、コールバックのベース URL を設定します。次の例は bridge 用の MCP 設定です。実際の構成に合わせて URL と認証を設定します。

```yaml
mcp_servers:
  beeper_bridge:
    url: https://bridge.example.test/mcp
    events: true
```

Hermes の MCP Events で会話を1つ購読し、gateway に Webhook のルートが登録されることを確認します。 [Hermes の MCP Events](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/mcp.md#mcp-events)

## Muse と Grok bot

Muse 用の receiver は、Webhook の署名を検証して、あらかじめ選んだサイドチャットへ通知します。MuseKnock の記事は認可と配信の挙動を調べる参考資料です。Receiver は独自に実装する予定です。受信したメッセージ本文は外部データとして扱い、配信先は設定から選びます。 [Muse Gadget SDK](https://github.com/facebookincubator/muse-gadget-sdk) · [MuseKnock の技術記事](https://zenn.dev/codehex/articles/33bc6ee330b880)

Grok bot は調査段階です。実際のチャットデータを渡す前に、使用する routine の Webhook が利用できることと、要求形式・認証を確認します。Muse と Grok bot のどちらも、Tailnet の公開先に実際の receiver やコネクターから到達できるかを確認します。
