<div align="center">

# 🌉 beeper-agent-bridge

**💬 Beeper に新着 → 🤖 AI エージェントが起動**

[![CI](https://github.com/yutakobayashidev/beeper-agent-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/yutakobayashidev/beeper-agent-bridge/actions/workflows/ci.yml)
[![Docker](https://github.com/yutakobayashidev/beeper-agent-bridge/actions/workflows/docker.yml/badge.svg)](https://github.com/yutakobayashidev/beeper-agent-bridge/actions/workflows/docker.yml)
[![GHCR](https://img.shields.io/badge/ghcr.io-images-2496ED?logo=docker&logoColor=white)](https://github.com/yutakobayashidev/beeper-agent-bridge/pkgs/container/beeper-agent-bridge)
[![Nix flake](https://img.shields.io/badge/Nix-flake-5277C3?logo=nixos&logoColor=white)](../../flake.nix)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow.svg)](../../LICENSE)
<br>
[![MCP Events](https://img.shields.io/badge/MCP-Events%20(SEP--3415)-8A2BE2)](running.md#mcp-events-の互換性)
[![Beeper](https://img.shields.io/badge/Beeper-Desktop%20%7C%20Server-6C47FF)](../../docs/beeper-hosts.md)
[![TypeScript](https://img.shields.io/badge/TypeScript-bridge-3178C6?logo=typescript&logoColor=white)](../../bridge/)
[![Python](https://img.shields.io/badge/Python-muse--link-3776AB?logo=python&logoColor=white)](../../muse-link/)

[English](../../README.md)

</div>

選んだ Beeper の会話に新着メッセージが届いたら、AI エージェントを起動するプロジェクトです。

Beeper は WhatsApp、Telegram、Signal、iMessage、Slack などをまとめて扱えるメッセンジャーで、内蔵の MCP を使うとエージェントがそのすべてでメッセージを読み書きできます。ただし、エージェントが動くのは頼まれたときだけで、新着が届いたことを知る手段がありません。この bridge は、その欠けている通知を足します。会話を選んでおくと、新着のたびにエージェントが起動し、Beeper MCP で会話を読んで、その会話について指示されたとおりに動きます。

## ✨ できること

- 📝 **要約と返信の下書き。** 特定の人やグループから連絡が来たら、エージェントが内容を要約したり、返信の下書きを作ったりします。
- 🛠️ **依頼から作業を始める。** 依頼のメッセージが来たら、エージェントが調べものや作業を始め、結果をその会話や指定した場所で報告します。
- 🚦 **通知の振り分け。** 大事なチャットだけを選んで購読し、すぐ見るべきメッセージと後でよいメッセージの振り分けをエージェントに任せます。

> [!NOTE]
> Bridge は届けるだけです。自分から返信することはなく、監視するのはエージェントが購読した会話だけです。届いたメッセージで何をするかは、エージェントと、あなたが与える指示で決まります。

## ⚙️ 仕組み

エージェントは Beeper 内蔵の MCP で会話を探し、bridge の MCP でその会話を購読します。Bridge は Beeper を監視し、新着をエージェントに届けます。MCP Events に対応するエージェントにはそのコールバックで、対応しないエージェントには運用者が設定した受信先への Webhook で届けます。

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

## 📦 リポジトリの構成

| ディレクトリ | 内容 | 動かし方 |
| --- | --- | --- |
| [`bridge/`](../../bridge/) | bridge 本体。TypeScript で書いた MCP サーバー | Docker イメージ `ghcr.io/yutakobayashidev/beeper-agent-bridge`、Nix パッケージ、ソース |
| [`muse-link/`](../../muse-link/) | イベントを Muse のサイドチャットに投稿する、送信専用の Muse ガジェット（Python） | Docker イメージ `ghcr.io/yutakobayashidev/beeper-agent-bridge-muse-link`、Nix パッケージ |
| [`docker/`](../../docker/) | 両方を Beeper の隣で動かす Docker Compose の構成 | `docker compose` |
| [`nix/`](../../nix/) | Nix パッケージ、Home Manager モジュール、コピーして使える[構成](../../nix/home.nix) | Nix flake |
| [`examples/`](../../examples/) | 離れたマシンから Beeper MCP を使うための[プロキシの例](../../examples/beeper-mcp-proxy/Caddyfile) | コピーして調整 |
| [`dev/`](../../dev/) | Beeper Server、bridge、Hermes をまとめた使い捨ての開発環境 | [開発環境](dev-environment.md) |

## 🚀 Docker で始める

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

4. [エージェントとの接続](#-エージェントとの接続)の表から、使うエージェントの手順に進みます。同じホストのエージェントは、`http://127.0.0.1:8787/mcp` にヘッダー `Authorization: Bearer <docker/.state/agent-token の中身>` を付けて接続します。

`setup.sh` が作るファイルの説明と、Nix やソースから動かす方法は[起動と設定](running.md)にあります。

## 🤖 エージェントとの接続

各手順には、bridge の設定とエージェント側の設定の両方を書いてあります。

| エージェント | イベントの受け取り方 | エージェント側で用意するもの | 確認状況 |
| --- | --- | --- | --- |
| [Hermes Agent](integrations.md#hermes-agent) | MCP Events | `config.yaml` の MCP サーバー2つと Webhook の設定、Webhook 用の HTTPS の URL | ✅ 確認済み |
| [Muse](integrations.md#muse) | muse-link への Webhook。muse-link がサイドチャットに投稿する | muse-link のペアリング、Muse の Tailscale 連携、カスタムコネクター | ✅ 確認済み |
| [Grok Bot](integrations.md#grok-bot) | Routine のトリガーへの Webhook | Webhook トリガー付きの routine、Tailscale プラグイン、カスタムコネクター | 🧪 未確認 |
| [ChatGPT Dots](integrations.md#chatgpt-dots) | MCP Events | OpenAI Secure MCP Tunnel と `tunnel-client`、ChatGPT のプラグイン | 🧪 未確認 |

別のマシンのエージェントは、ループバックの bridge に届きません。[ネットワーク](integrations.md#ネットワーク)に、Tailscale Serve で bridge と Beeper MCP を tailnet に公開する方法、tailnet のアドレスへのコールバックを許可する方法、Secure MCP Tunnel を使う場面を書いてあります。

## ❄️ Nix で動かす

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

オプションと、Beeper Server を同じ方法で動かす例は [Nix と Home Manager で動かす](running.md#nix-と-home-manager-で動かす)にあります。

## 📚 ドキュメント

- [起動と設定](running.md): Docker、Nix、設定ファイル、環境変数
- [Beeper の導入](beeper-hosts.md): Beeper Desktop と Beeper Server の準備
- [エージェントとの接続](integrations.md): エージェントごとの接続手順
- [ネットワーク](integrations.md#ネットワーク): tailnet、コールバック、Secure MCP Tunnel
- [イベントの挙動](events.md) · [アーキテクチャ](architecture.md) · [用語集](glossary.md) · [開発環境](dev-environment.md)
- 設計判断: [起動経路の調査](adr/0001-agent-trigger-interfaces.md) · [配信の設計](adr/0002-event-delivery-pipeline.md) · [購読の登録](adr/0003-agent-registered-subscriptions.md) · [Muse への配信](adr/0004-muse-send-only-gadget.md)
