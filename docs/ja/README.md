# beeper-agent-bridge

[English](../../README.md)

選んだ Beeper の会話に新着メッセージが届いたら、Webhook で AI エージェントや自動処理を起動するプロジェクトです。MCP Events に対応するエージェントはそれで購読します。対応しないエージェントは MCP のツールで購読し、bridge は運用者が接続ごとに紐付けた Webhook の受信先へ配信します。Hermes Agent と Muse は実機で配信まで確認済みで、Grok Bot と ChatGPT Dots は未検証です。手順は[エージェントとの接続](integrations.md)にあります。

## Beeper の導入方式

| 方式 | 向いている環境 | 手順 |
| --- | --- | --- |
| Beeper Desktop | ログイン済みの Desktop を常時起動し、画面で OAuth を承認できる | [Desktop](beeper-hosts.md#beeper-desktop) |
| Beeper Server | GUI のない環境で、状態を保存しながら常駐サービスとして動かしたい | [Server](beeper-hosts.md#beeper-server) · [Nix 構成例](../../examples/nix/beeper-server.nix) |

## イベントを受け取る流れ

1. Beeper MCP で対象の会話を探し、`chatId` を取得します。
2. その ID の新着を購読します。エージェントが bridge の MCP に購読を登録します。MCP Events に対応しないエージェントには購読登録用のツールを用意し、通知の受信先は運用者が接続ごとに設定します。
3. Bridge が Beeper の WebSocket で会話を監視し、該当するイベントを届けます。エージェントは必要に応じて Beeper MCP から前後の会話を取得します。

[アーキテクチャ](architecture.md) · [起動と設定](running.md) · [開発環境](dev-environment.md) · [エージェントとの接続](integrations.md) · [イベントの挙動](events.md) · [用語集](glossary.md)

[起動経路の調査](adr/0001-agent-trigger-interfaces.md) · [配信の設計](adr/0002-event-delivery-pipeline.md) · [購読の登録](adr/0003-agent-registered-subscriptions.md) · [Muse への配信](adr/0004-muse-send-only-gadget.md)
