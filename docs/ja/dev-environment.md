# 開発環境

[日本語トップ](README.md) · [English](../dev-environment.md)

Beeper Server、bridge、Hermes を Docker Compose で使い捨てで動かします。普段使いの Hermes や Beeper Server には触れません。

## 用意するもの

- x86_64 Linux の Docker と Nix
- Beeper のアカウントと、ログイン済みの別端末（スマホなど）
- Hermes 用の Mistral の API キー。Codex などの OAuth ログインは、普段使いの Hermes と同じアカウントだと古いトークンが失効するので使いません

## 起動

1. Beeper Server のイメージを作ります。Beeper のバイナリは非フリーなので、手元でビルドし、レジストリには上げません。

   ```sh
   nix build .#beeper-server-image && docker load < result
   ```

2. 秘密情報を作ります。`dev/.env` と `dev/.state/` は Git の管理外です。

   ```sh
   dev/setup.sh
   ```

3. `dev/.env` に `MISTRAL_API_KEY` を書き、Beeper だけを起動します。

   ```sh
   docker compose -f dev/compose.yaml up -d beeper
   ```

4. メールのコードで Beeper にログインします。トークンは表示せず `dev/.env` に書き込みます。

   ```sh
   dev/beeper-login.sh
   ```

5. 別端末で新しい端末を承認します。絵文字を見比べて両方で確定します。暗号化された過去のメッセージを読むために必要で、新着の受信だけなら省略できます。

   ```sh
   dev/beeper-verify.sh
   ```

6. 残りを起動します。

   ```sh
   docker compose -f dev/compose.yaml up -d --build
   ```

## 構成

| サービス | 内容 |
| --- | --- |
| `beeper` | nur-packages の Beeper Server と CLI を Nix でイメージにしたもの。データは `beeper-data` ボリューム |
| `bridge` | このリポジトリ。`hermes` という接続名で Hermes を受け付ける |
| `hermes-tls` | Hermes の Webhook の前で TLS を終端する Caddy |
| `hermes` | 公式イメージ。Beeper の標準 MCP と bridge の MCP（`events: true`）を登録し、Webhook を 8644 番で受ける |

Hermes は `https://` のコールバック先でしか購読しないため、`hermes-tls`（Caddy）が自前の CA で TLS を終端し、8644 番に転送します。このルート証明書を信頼するのは bridge だけです。コールバック先 `https://hermes-tls` は、`dev/.state/bridge-config.json` で `172.28.5.11` に固定して許可しています。Compose のネットワークの外からは届きません。

## トークン

Beeper Server のヘッドレス環境では、OAuth の承認に Beeper アプリの画面が必要です。そのため、ログイン時に Server が保存するセッションのトークンを Desktop API と MCP の Bearer に使います。本番の構成と同じ方式です。このトークンは送信も含めて何でもできるので、`dev/.env` の外に出さないでください。

## 片付け

```sh
docker compose -f dev/compose.yaml down -v
```

状態はすべて消えますが、Beeper のアカウントにはログインした端末が残ります。Desktop API にログアウトの操作がないため、別端末の Beeper の設定から端末を削除してください。
