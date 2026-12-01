---
status: proposed
---

# 0001 エージェントの起動経路に合わせて配信する

[English](../../adr/0001-agent-trigger-interfaces.md)

Beeper の新着で常駐エージェントを動かすため、MCP Events による起動と、MCP Events に対応しないエージェント向けの起動経路の両方を扱う。イベントと配信の記録は共通化し、宛先ごとの認証、ペイロード、受付結果の解釈は配信アダプターに置く。

## インターフェース調査（2026年12月1日）

| 対象 | 外部起動の入口 | Bridge での扱い |
| --- | --- | --- |
| ChatGPT Dots | ChatGPT が `events/list`・`events/subscribe`・`events/unsubscribe` を呼ぶ。サーバーが署名付きの検証リクエストを送り、登録後はイベントを HTTPS で配送する。 | MCP Events の契約を実装する。MCP の接続には OpenAI Secure MCP Tunnel を使い、コールバックへは bridge から HTTPS で送る。 [MCP Events](https://developers.openai.com/plugins/build/mcp-events) · [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) |
| Hermes Agent | MCP Events は `events: true` と稼働中の gateway が必要。購読で動的 Webhook が作られ、Hermes が署名付き検証・購読更新・イベント ID による重複排除を扱う。汎用の受信 Webhook もあり、運用者がルートと署名方式を設定できる。 | MCP Events と運用者設定の両方を検証する。汎用ルートには対応する Hermes の版で Standard Webhooks の署名を使う。Tailnet 内のコールバックは運用者が許可する。 [MCP Events](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp#mcp-events-experimental) · [Webhooks](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/webhooks) |
| Grok Bot | routine に Webhook トリガーを設定すると、発行された URL に bearer キー付きで POST できる。JSON 本文は routine へ渡り、HTTP 200 は実行開始の受付を示す。MCP Events には未対応で、公式資料ではベータ後の予定とされている。Tailscale 連携では tailnet のデバイスとして参加し、Bot のコンピューターから tailnet 上のホストへ接続できる。 | 運用者が routine を登録する。Tailnet 内の bridge から発行先へ外向きに送るため、Grok Bot を tailnet に参加させる必要はない。Routine が Beeper MCP で文脈を取得する場合だけ Tailscale 連携を使う。冪等キーによる重複排除の保証は資料で確認できていない。 [公式の routine ガイド](https://docs.x.ai/grok-bot/skills-routines-and-automations) · [MCP 対応表](https://docs.x.ai/grok-bot/mcp) · [Tailscale プラグイン](https://github.com/cursor/plugins/blob/main/third_party/tailscale/README.md) |
| Muse | 公開 Gadget SDK には、認可済み Gadget からサイドチャットへメッセージを送る経路がある。MuseKnock はその経路に Webhook をつなげた事例。カスタム MCP コネクター自体が外部イベントで Muse を起動できるという根拠は確認できていない。Tailscale 連携の Muse は tailnet のノードになるが、接続は Muse 側から始めるものに限られる。Tailnet 上の MCP サーバーをカスタムコネクターとして登録し、ツールを呼べることは実機で確認済み。 | MCP Events は使わない。Muse が購読を登録する仕組みがなく、tailnet 上の bridge から Muse のノードへ接続することもできない。公式 Gadget SDK の送信専用デバイス `muse-link` 経由で届ける（[ADR 0004](0004-muse-send-only-gadget.md)）。MuseKnock の送信部分は公式 SDK と同じ API の再実装で、非公開 API を使うのは既定のブラウザ認可だけ。 [Gadget SDK](https://github.com/facebookincubator/muse-gadget-sdk) · [MuseKnock 技術記事](https://zenn.dev/codehex/articles/33bc6ee330b880) · [Muse と Tailscale](https://tailscale.com/blog/meta-muse-ai-agent-tailscale) |

表はドキュメントから確認した契約。Hermes は開発環境で、購読から配信、実行開始まで実機で確認した（2026-12-01、v0.23.5）。購読には `https://` の `public_url` と、存在する `deliver` 先（`log` など）が必要で、解除は `delivery.url` だけで送られる。Beeper MCP が返す会話 ID は短いローカル ID なので、bridge が正式な ID に解決する。実アカウントでの接続、Gadget からの通知による実行開始、ホスト型コネクターから Tailnet への到達性は未検証。Tailnet の HTTPS 公開は、そのネットワークへ到達できるクライアントに限る。

## 比較した構成

全サービスを MCP Events に揃えると購読を一元管理できるが、Grok Bot の bearer 付き routine や Muse の Gadget 連携をそのまま呼べない。サービスごとに監視から実装すると、同じ会話を購読した際に再接続・重複排除・購読解除の処理が分かれる。監視は共有し、配信先との契約が変わる部分だけをアダプターへ置く。配信の受付とエージェントの実行完了は別の事実として扱う。
