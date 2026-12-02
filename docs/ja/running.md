# 起動と設定

[日本語トップ](README.md) · [English](../running.md)

Bridge は Beeper の Desktop API に接続し、`/mcp` で MCP を提供します。Beeper は Desktop API と WebSocket をループバックでしか公開しないため、bridge は Beeper と同じホストで動かします。起動方法は [Docker](#docker)、[Nix と Home Manager](#nix-と-home-manager-で動かす)、[ソースから](#ソースから動かす)の3つです。どの方法でも、同じ[環境変数](#環境変数)と[設定ファイル](#設定ファイル)を読みます。

## Docker

[`docker/compose.yaml`](../../docker/compose.yaml) は、公開済みのイメージをホストのネットワークで動かします。そのため bridge は `127.0.0.1:23373` の Beeper に接続し、`127.0.0.1:8787` で待ち受けます。Linux が必要です。macOS と Windows の Docker Desktop では、コンテナからホストのループバックをこの方法で共有できません。

1. `docker/setup.sh` を実行します。muse-link も使う場合は `docker/setup.sh --muse` です。再実行しても既存のファイルは上書きしません。
2. Beeper のトークンを `docker/.state/beeper-token` に保存します（[Beeper の導入](beeper-hosts.md)）。
3. `docker compose -f docker/compose.yaml up -d` で起動します。muse-link も動かす場合は、先に `docker/.env` の `MUSE_SDK_TOKEN` を埋め、`--profile muse` を付けます。

`setup.sh` は次のファイルを作ります。`docker/.env` と `docker/.state/` は Git の管理外です。

| ファイル | 内容 |
| --- | --- |
| `docker/.env` | bridge を動かす UID と GID、`MUSE_SDK_TOKEN`。rootless Docker では UID を 0 にします。コンテナ内の root がホストの実行ユーザーに対応するためです。 |
| `docker/.state/config.json` | 接続 `agent` を1つ持つ[設定ファイル](#設定ファイル)。`--muse` を付けると、イベントを muse-link に送る接続 `muse` も加えます。 |
| `docker/.state/agent-token` | エージェントが bridge に送る bearer トークン。設定ファイルには SHA-256 だけを書きます。 |
| `docker/.state/credential-key` | コールバックの署名鍵を暗号化する鍵。作り直すと保存済みの購読を使えなくなります。 |
| `docker/.state/muse-connection-token`、`muse-link-token` | `--muse` のときだけ作ります。Muse が bridge に送るトークンと、bridge が muse-link に送るトークンです。 |
| `docker/.state/data/` | SQLite のデータベース。 |

エージェントを追加するときは、[エージェントとの接続](integrations.md#共通の準備)の手順でトークンを作り、その SHA-256 を `connections` に加えてから `docker compose -f docker/compose.yaml restart bridge` で再起動します。更新は `docker compose -f docker/compose.yaml pull` のあとに `up -d` です。

muse-link のペアリングでは、`docker compose -f docker/compose.yaml logs -f muse-link` でログを追います。未ペアリングの間は、Muse アプリで追加するデバイス名（`MuseGadgetXXXXXX` など）がログに出ます（[Muse](integrations.md#muse)）。

## Nix と Home Manager で動かす

flake は `packages.x86_64-linux.beeper-agent-bridge` と `packages.x86_64-linux.muse-link`、Home Manager のモジュール `homeManagerModules.default` を出します。モジュールは2つのユーザーサービスを定義し、秘密情報はファイルのパスで受け取ります（sops-nix などで置いたファイルを指定します）。

```nix
{
  imports = [ inputs.beeper-agent-bridge.homeManagerModules.default ];
  services.beeper-agent-bridge = {
    enable = true;
    beeperTokenFile = config.sops.secrets.beeper-token.path;
    configFile = config.sops.templates."beeper-agent-bridge.json".path;
  };
  services.muse-link = {
    enable = true;
    sdkTokenFile = config.sops.secrets.muse-sdk-token.path;
  };
}
```

- bridge は既定で `127.0.0.1:8787` で待ち受け、`beeper-server.service` の起動後に動きます。暗号化の鍵は初回の起動時に状態ディレクトリへ作ります。
- muse-link は既定で `127.0.0.1:8788` で待ち受けます。bearer トークンは初回の起動時に作るので、bridge の設定の受信先の `tokenFile` に同じパスを指定します。未ペアリングなら、ログに Muse アプリで追加するデバイス名が出ます。
- `services.muse-link.prompt` で、各イベントの前に付ける指示文を設定できます（`MUSE_LINK_PROMPT_FILE`）。未設定なら既定の指示文を使います。詳しくは [Muse](integrations.md#muse) を見てください。
- muse-link のパッケージは、公式 SDK が拒否するルート証明書を除いた証明書の束を使います。`/etc/ssl/certs` は読みません。
- 設定ファイルに入るのはエージェントのトークンの SHA-256 だけです。sops-nix を使わない場合は、`configFile = "${pkgs.writeText "bridge.json" (builtins.toJSON { connections = [ ... ]; })}"` のように Nix store のファイルにできます。

Beeper Server もユーザーサービスにする場合は、flake が x86_64 Linux 向けにビルドするパッケージを使います。起動後のログインは [Beeper の導入](beeper-hosts.md#beeper-server)の手順で行います。

```nix
{ pkgs, inputs, ... }:
let
  beeper = inputs.beeper-agent-bridge.packages.${pkgs.stdenv.hostPlatform.system};
in
{
  home.packages = [ beeper.beeper-cli ];
  systemd.user.services.beeper-server = {
    Unit.Description = "Beeper Server";
    Service = {
      ExecStart = "${beeper.beeper-server}/bin/beeper-server --host=127.0.0.1 --port=23373 --data-dir=%h/.local/state/beeper-server";
      UMask = "0077";
      Restart = "on-failure";
      RestartSec = 5;
    };
    Install.WantedBy = [ "default.target" ];
  };
}
```

## ソースから動かす

Bridge は [`bridge/`](../../bridge/) にある pnpm のプロジェクトで、Node.js 24 が必要です。

```sh
cd bridge
pnpm install
BRIDGE_CONFIG_FILE=/etc/beeper-agent-bridge/config.json \
BRIDGE_DB_PATH=/var/lib/beeper-agent-bridge/bridge.sqlite \
BRIDGE_CREDENTIAL_KEY_FILE=/run/secrets/bridge-credential-key \
BEEPER_TOKEN_FILE=/run/secrets/beeper-token \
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
| `BEEPER_TOKEN_FILE` | Desktop API のトークンを書いたファイル。`BEEPER_TOKEN` が未設定のときに読む |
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

`callbackDestinations` は、プライベートなネットワーク上のコールバック先を許可する一覧です。オリジンごとに、DNS が返すべき IP アドレスを固定します。Tailscale、RFC 1918、IPv6 のユニークローカルのアドレスだけを指定でき、ループバックとリンクローカルは指定しても拒否します。一覧にあるオリジンには HTTP と 443 以外のポートも使えます。一覧にないコールバックは、公開アドレスの HTTPS（443）に限ります。`receiver` の URL は運用者が書く宛先なので、この制限の対象外です。同じホストのループバック（`http://127.0.0.1:8788/...` など）にも送れます。

## MCP Events の互換性

Bridge は SEP-3415 の `io.modelcontextprotocol/events` 拡張として対応を表明し、試作仕様を読むクライアント向けにトップレベルの `events` も併記します。エラーコードは SEP-3415 の番号（解除対象がない場合は `-32023`、コールバックの検証失敗は `-32027`）を使います。履歴の再生には対応しないため、配信と購読の応答の `cursor` は常に `null` です。
