# Beeper の導入

[日本語トップ](README.md) · [English](../beeper-hosts.md)

チャットの検索とイベント監視は、同じ Beeper インスタンスに接続します。イベント購読の前に、MCP から対象の会話を取得できることを確認します。

## Beeper Desktop

1. Desktop にログインし、**Settings → Developers** で Desktop API を有効にします。
2. 内蔵 MCP（通常は `http://127.0.0.1:23373/v0/mcp`）へ接続します。対応クライアントでは Beeper の OAuth 認可を画面で承認します。固定 bearer を指定できるクライアントでは Developer 設定からトークンを発行できます。
3. MCP で会話を検索します。イベント監視には `GET /v1/info` が返す WebSocket の接続先を確認し、認証して接続します。

監視中は Desktop を起動しておきます。 [Beeper MCP](https://developers.beeper.com/desktop-api/mcp/) · [WebSocket](https://developers.beeper.com/desktop-api/websocket-experimental/)

## Beeper Server

`beeper-server` と `beeper-cli` を用意します。[Home Manager 構成例](../../examples/nix/beeper-server.nix) は、両パッケージを Nix のパッケージセットから受け取ります。パッケージ定義は [nur-packages](https://github.com/yutakobayashidev/nur-packages/tree/main/pkgs/beeper-server) にあります。構成を適用し、サーバー上の対話端末でログインします。

```sh
systemctl --user status beeper-server
beeper-cli setup --remote http://127.0.0.1:23373 --target headless --email YOUR_EMAIL
beeper-cli status --target headless --json
beeper-cli chats list --target headless --limit 1
```

systemd が Beeper Server を起動する構成では、CLI に `--remote` を指定します。サーバーの状態は `~/.local/state/beeper-server`、CLI の認証情報は CLI が指定する保存先に永続化します。ログアウト後も稼働させる場合はユーザーの linger を有効にします。nightly が待ち受け前に落ちる場合、実行時ライブラリと ELF のパッチに使う環境を確認してください。元の Nix 構成では両方に stable nixpkgs を使っています。 [dotnix の運用記録](https://github.com/yutakobayashidev/dotnix/blob/main/docs/beeper-server.md)

離れたマシンから MCP に接続する場合は、限定公開の HTTPS 入口から `/v0/mcp` だけを転送する構成を使えます。[Caddy 構成例](../../examples/nix/Caddyfile) は非公開の Unix ソケットで待ち受けます。プロキシの実行用ディレクトリを用意し、`BEEPER_MCP_TOKEN` を実行時のシークレットとして渡します。転送先の MCP には送信などの書き込み機能もあるため、入口で利用者を制限します。Bridge は Beeper と同じホストで動かし、WebSocket はループバックのまま利用します。 [dotnix のプロキシ設定](https://github.com/yutakobayashidev/dotnix/blob/main/systems/nixos/UM790-Pro/beeper-mcp.nix)

## BeeperBox

[BeeperBox](https://github.com/hamr0/beeperbox) は Docker 内で Beeper Desktop を動かし、初回セットアップに noVNC を使います。BeeperBox 独自の MCP を使う場合は、Desktop API と同じ会話 ID が返ることを確認します。標準 Beeper MCP を使う場合は、選んだイメージの Desktop API でその接続先が使えることを確認します。

```sh
docker compose -f examples/docker/compose.yaml up -d
```

1. Docker ホストで `http://127.0.0.1:6080/vnc.html` を開きます。リモートホストなら SSH でループバックのポートを転送します。
2. Desktop にログインし、Developer 設定から API を有効にしてトークンを作ります。
3. BeeperBox の MCP を使う場合は、保護した env ファイルに `BEEPER_TOKEN` を設定し、`docker compose --env-file /path/to/beeperbox.env -f examples/docker/compose.yaml up -d` を実行します。
4. 実際に会話を検索し、新着が WebSocket に届くことを確認します。

BeeperBox 独自の送信 Webhook については upstream のガイドを参照してください。このプロジェクトの bridge は購読先ごとに会話を絞ります。
