# beeper-agent-bridge

[English](../../README.md)

選んだ Beeper の会話に新着メッセージが届いたら、AI エージェントを起動するプロジェクトです。エージェントは Beeper 内蔵の MCP で会話を探し、bridge の MCP でその会話を購読します。Bridge は Beeper を監視し、新着をエージェントに届けます。MCP Events に対応するエージェントにはそのコールバックで、対応しないエージェントには運用者が設定した受信先への Webhook で届けます。

```mermaid
flowchart LR
  beeper["Beeper Desktop / Beeper Server"]
  bridge["beeper-agent-bridge"]
  agent["エージェント: Hermes、Muse、Grok Bot、ChatGPT Dots"]
  receiver["Webhook の受信先（muse-link など）"]

  agent -->|"1. 会話を探す（Beeper MCP）"| beeper
  agent -->|"2. 購読する（bridge の MCP）"| bridge
  beeper -->|"3. 新着（WebSocket）"| bridge
  bridge -->|"4a. MCP Events のコールバック"| agent
  bridge -->|"4b. Webhook"| receiver
  receiver --> agent
```

## リポジトリの構成

| ディレクトリ | 内容 | 動かし方 |
| --- | --- | --- |
| [`bridge/`](../../bridge/) | bridge 本体。TypeScript で書いた MCP サーバー | Docker イメージ `ghcr.io/yutakobayashidev/beeper-agent-bridge`、Nix パッケージ、ソース |
| [`muse-link/`](../../muse-link/) | イベントを Muse のサイドチャットに投稿する、送信専用の Muse ガジェット（Python） | Docker イメージ `ghcr.io/yutakobayashidev/beeper-agent-bridge-muse-link`、Nix パッケージ |
| [`docker/`](../../docker/) | 両方を Beeper の隣で動かす Docker Compose の構成 | `docker compose` |
| [`nix/`](../../nix/) | Nix パッケージと Home Manager モジュール | Nix flake |
| [`examples/`](../../examples/) | そのまま適用できる [Home Manager の構成例](../../examples/home-manager/)と、離れたマシンから Beeper MCP を使うための[プロキシの例](../../examples/beeper-mcp-proxy/Caddyfile) | コピーして調整 |
| [`dev/`](../../dev/) | Beeper Server、bridge、Hermes をまとめた使い捨ての開発環境 | [開発環境](dev-environment.md) |

## Docker で始める

Docker が入った Linux のホストに、ログイン済みの Beeper が必要です。Desktop API を有効にした [Beeper Desktop](beeper-hosts.md#beeper-desktop) か、[Beeper Server](beeper-hosts.md#beeper-server) を使います。

1. リポジトリを取得し、秘密情報と設定ファイルを作ります。muse-link も使う場合は `--muse` を付けます。

   ```sh
   git clone https://github.com/yutakobayashidev/beeper-agent-bridge
   cd beeper-agent-bridge
   docker/setup.sh
   ```

2. Beeper Desktop API のトークンを `docker/.state/beeper-token` に保存します。Beeper Desktop では **Settings → Developers** で作れます。Beeper Server の場合は [Beeper の導入](beeper-hosts.md#beeper-server)を見てください。
3. Bridge を起動します。

   ```sh
   docker compose -f docker/compose.yaml up -d
   ```

4. エージェントに MCP サーバーとして `http://127.0.0.1:8787/mcp` を追加し、ヘッダー `Authorization: Bearer <docker/.state/agent-token の中身>` を設定します。続きは下の表から、使うエージェントの手順を見てください。

`setup.sh` が作るファイルの説明と、Nix やソースから動かす方法は[起動と設定](running.md)にあります。

## エージェントとの接続

| エージェント | イベントの受け取り方 | 確認状況 | 手順 |
| --- | --- | --- | --- |
| Hermes Agent | MCP Events | 確認済み | [Hermes Agent](integrations.md#hermes-agent) |
| Muse | muse-link への Webhook。muse-link がサイドチャットに投稿する | 確認済み | [Muse](integrations.md#muse) |
| Grok Bot | ルーチンのトリガーへの Webhook | 未確認 | [Grok Bot](integrations.md#grok-bot) |
| ChatGPT Dots | MCP Events | 未確認 | [ChatGPT Dots](integrations.md#chatgpt-dots) |

## Nix で動かす

flake はパッケージ `beeper-agent-bridge` と `muse-link`、両方をユーザーサービスとして動かす Home Manager モジュール `homeManagerModules.default` を提供します。

```nix
{
  imports = [ inputs.beeper-agent-bridge.homeManagerModules.default ];
  services.beeper-agent-bridge = {
    enable = true;
    beeperTokenFile = config.sops.secrets.beeper-token.path;
    configFile = config.sops.templates."beeper-agent-bridge.json".path;
  };
}
```

Beeper Server も含めた構成の全体は [`examples/home-manager/`](../../examples/home-manager/) にあります。オプションは [Nix と Home Manager で動かす](running.md#nix-と-home-manager-で動かす)にあります。

## ドキュメント

- [起動と設定](running.md): Docker、Nix、設定ファイル、環境変数
- [Beeper の導入](beeper-hosts.md): Beeper Desktop と Beeper Server の準備
- [エージェントとの接続](integrations.md): エージェントごとの接続とネットワーク
- [イベントの挙動](events.md) · [アーキテクチャ](architecture.md) · [用語集](glossary.md) · [開発環境](dev-environment.md)
- 設計判断: [起動経路の調査](adr/0001-agent-trigger-interfaces.md) · [配信の設計](adr/0002-event-delivery-pipeline.md) · [購読の登録](adr/0003-agent-registered-subscriptions.md) · [Muse への配信](adr/0004-muse-send-only-gadget.md)
