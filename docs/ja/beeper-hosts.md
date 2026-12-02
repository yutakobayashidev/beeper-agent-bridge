# Beeper の導入

[日本語トップ](README.md) · [English](../beeper-hosts.md)

チャットの検索とイベント監視は、同じ Beeper インスタンスに接続します。イベント購読の前に、MCP から対象の会話を取得できることを確認します。

## Beeper Desktop

1. Desktop にログインし、**Settings → Developers** で Desktop API を有効にします。
2. 内蔵 MCP（通常は `http://127.0.0.1:23373/v0/mcp`）へ接続します。対応クライアントでは Beeper の OAuth 認可を画面で承認します。固定 bearer を指定できるクライアントでは Developer 設定からトークンを発行できます。
3. MCP で会話を検索します。イベント監視には `GET /v1/info` が返す WebSocket の接続先を確認し、認証して接続します。

監視中は Desktop を起動しておきます。 [Beeper MCP](https://developers.beeper.com/desktop-api/mcp/) · [WebSocket](https://developers.beeper.com/desktop-api/websocket-experimental/)

## Beeper Server

`beeper-server` と `beeper-cli` を用意します。Nix では、[Home Manager の構成例](../../examples/home-manager/)で Beeper Server と bridge をまとめて動かせます。両パッケージはこのリポジトリの flake から取得し、flake は [nur-packages](https://github.com/yutakobayashidev/nur-packages/tree/main/pkgs/beeper-server) の定義でビルドします。サーバーを起動し、サーバー上の対話端末でログインします。

```sh
systemctl --user status beeper-server
beeper-cli setup --remote http://127.0.0.1:23373 --target headless --email YOUR_EMAIL
beeper-cli status --target headless --json
beeper-cli chats list --target headless --limit 1
```

Bridge とエージェントは、Beeper Server がログイン時に保存するセッショントークンで認証します。このトークンではメッセージの送信を含めてアカウントのすべての操作ができるため、画面に表示せずファイルへ直接書き出します。[Docker で動かす](running.md#docker)場合は次のとおりです。

```sh
(umask 077; sqlite3 -readonly ~/.local/state/beeper-server/account.db \
  'SELECT access_token FROM account LIMIT 1' > docker/.state/beeper-token)
```

systemd が Beeper Server を起動する構成では、CLI に `--remote` を指定します。サーバーの状態は `~/.local/state/beeper-server`、CLI の認証情報は CLI が指定する保存先に永続化します。ログアウト後も稼働させる場合はユーザーの linger を有効にします。nightly が待ち受け前に落ちる場合、実行時ライブラリと ELF のパッチに使う環境を確認してください。元の Nix 構成では両方に stable nixpkgs を使っています。 [dotnix の運用記録](https://github.com/yutakobayashidev/dotnix/blob/main/docs/beeper-server.md)

離れたマシンから MCP に接続する場合は、限定公開の HTTPS 入口から `/v0/mcp` だけを転送する構成を使えます。[Caddy 構成例](../../examples/beeper-mcp-proxy/Caddyfile) は非公開の Unix ソケットで待ち受けます。プロキシの実行用ディレクトリを用意し、`BEEPER_MCP_TOKEN` を実行時のシークレットとして渡します。転送先の MCP には送信などの書き込み機能もあるため、入口で利用者を制限します。Bridge は Beeper と同じホストで動かし、WebSocket はループバックのまま利用します。 [dotnix のプロキシ設定](https://github.com/yutakobayashidev/dotnix/blob/main/systems/nixos/UM790-Pro/beeper-mcp.nix)
