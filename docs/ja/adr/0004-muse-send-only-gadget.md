---
status: proposed
---

# 0004 Muse へは公式 Gadget SDK の送信専用デバイスで届ける

[English](../../adr/0004-muse-send-only-gadget.md)

Muse は MCP Events の購読を登録できず、tailnet からの着信も受けない（[ADR 0001](0001-agent-trigger-interfaces.md)）。そこで、Muse のサイドチャットへ投稿する中間のサービス `muse-link` を置き、bridge からは bearer と `Idempotency-Key` を付けた汎用の Webhook として送る。`muse-link` は公式の Muse Gadget SDK（Apache-2.0、コミットとアーカイブのハッシュで固定）の常駐サービスを継承し、コマンドを一つも登録しない。認証情報は Bluetooth LE のペアリングで一度だけ受け取り、以後はボリュームに保存したトークンを SDK が更新する。

## 検討した案

- **公式 SDK の常駐サービスをそのまま使う:** `system.run`、`file.read`、`file.write` が必ず登録され、Muse がそのマシンでシェルを使える。HTTP の受け口もない。
- **MuseKnock をそのまま使う:** Cloudflare Workers に依存し、ライセンスもない。既定の認可は Muse の Web ログインの非公開 API でデバイスのトークンを発行する。送信部分は公式 SDK と同じ API の再実装で、登録するコマンドは空である。
- **非公開のログイン API で Bluetooth を省く:** Muse 側の変更で予告なく壊れ、パスワードと認証コードを自作のコードに通すことになる。公式の手順では、デバイスのトークンはログイン済みのアプリから Bluetooth 越しに渡される。

## 影響

最初のペアリングには、Bluetooth LE を持つホストの BlueZ に D-Bus で接続できる必要がある。2026-12-01 に UM790-Pro（Intel AX210）で、root なしのペアリング、コマンドなしでの登録、サイドチャットへの投稿、同じ `Idempotency-Key` での重複排除を確認した。`muse-link` は、送信が始まったあとに結果が分からなくなった通知を「受付不明」とし、自動では再送しない。
