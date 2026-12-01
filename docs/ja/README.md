# beeper-agent-bridge

[English](../../README.md)

選んだ Beeper の会話に新着メッセージが届いたら、Webhook で AI エージェントや自動処理を起動するプロジェクトです。現在は導入ガイドと構成例を用意しています。イベントを配信する bridge 本体は実装予定です。

## Beeper の導入方式

| 方式 | 向いている環境 | 手順 |
| --- | --- | --- |
| Beeper Desktop | ログイン済みの Desktop を常時起動し、画面で OAuth を承認できる | [Desktop](beeper-hosts.md#beeper-desktop) |
| Beeper Server | GUI のない環境で、状態を保存しながら常駐サービスとして動かしたい | [Server](beeper-hosts.md#beeper-server) · [Nix 構成例](../../examples/nix/beeper-server.nix) |
| BeeperBox | Docker で動かし、初回ログインに noVNC を使える | [BeeperBox](beeper-hosts.md#beeperbox) · [Docker 構成例](../../examples/docker/compose.yaml) |

## イベントを受け取る流れ

1. Beeper MCP で対象の会話を探し、`chatId` を取得します。
2. その ID の新着を購読します。購読には MCP Events を使えます。独自の起動 API を持つ受信先には、運用者が Webhook の宛先を設定する想定です。
3. Bridge が Beeper の WebSocket で会話を監視し、該当するイベントを届けます。エージェントは必要に応じて Beeper MCP から前後の会話を取得します。

[エージェントとの接続](integrations.md) · [イベントの挙動](events.md) · [用語集](glossary.md)

[起動経路の調査](adr/0001-agent-trigger-interfaces.md) · [配信の設計](adr/0002-event-delivery-pipeline.md)
