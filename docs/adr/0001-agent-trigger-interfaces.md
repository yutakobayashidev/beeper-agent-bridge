---
status: proposed
---

# 0001 Deliver events through each agent's trigger interface

[日本語](../ja/adr/0001-agent-trigger-interfaces.md)

Support both MCP Events and trigger paths for agents without MCP Events. Share the event and delivery records, and let each delivery adapter handle the destination's credentials, payload, and acknowledgement.

## Interface survey (December 1, 2026)

| Target | External trigger | Bridge integration |
| --- | --- | --- |
| ChatGPT Dots | ChatGPT discovers, creates, and removes subscriptions using `events/*`. The server verifies the callback with a signed challenge and delivers events over HTTPS. | Implement the MCP Events contract. Use OpenAI Secure MCP Tunnel for MCP access and send callbacks over outbound HTTPS. [MCP Events](https://developers.openai.com/plugins/build/mcp-events) · [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) |
| Hermes Agent | With `events: true` and a running gateway, an MCP Events subscription creates a dynamic webhook route. Hermes handles challenge verification, renewal, and deduplication by event ID. It also accepts generic inbound webhooks on operator-configured routes. | Verify both paths. Use Standard Webhooks signatures for a generic route on a supported Hermes version. Operators explicitly allow Tailnet callback destinations. [MCP Events](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp#mcp-events-experimental) · [Webhooks](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/webhooks) |
| Grok Bot | A routine can issue a trigger URL and bearer key. An HTTPS POST passes optional JSON to the routine. HTTP 200 acknowledges that a run started. MCP Events is not yet supported; the docs list it as planned after the beta. With the Tailscale integration, Grok Bot joins the tailnet as a device, and its computer can connect to tailnet hosts. | Operators configure a routine. Send from the Tailnet deployment to the issued URL over outbound HTTPS, so Grok Bot does not need to join the tailnet. Use the Tailscale integration only when the routine reads context through Beeper MCP. The docs give no idempotency guarantee. [Official routine guide](https://docs.x.ai/grok-bot/skills-routines-and-automations) · [MCP support](https://docs.x.ai/grok-bot/mcp) · [Tailscale plugin](https://github.com/cursor/plugins/blob/main/third_party/tailscale/README.md) |
| Muse | The public Gadget SDK lets an authorized Gadget send a message to a side chat. MuseKnock demonstrates connecting webhooks to that path. We found no documented proactive trigger through the custom MCP connector itself. With the Tailscale integration, Muse joins the tailnet as a node but only makes outbound connections. We confirmed on a live account that a custom connector can call tools on an MCP server on the tailnet. | Do not use MCP Events. Muse has no way to register a subscription, and the bridge on the tailnet cannot connect to the Muse node. Deliver through `muse-link`, a send-only device on the official Gadget SDK ([ADR 0004](0004-muse-send-only-gadget.md)). MuseKnock's sending path reimplements the official SDK's API; only its default browser authorization uses a private API. [Gadget SDK](https://github.com/facebookincubator/muse-gadget-sdk) · [MuseKnock write-up](https://zenn.dev/codehex/articles/33bc6ee330b880) · [Muse and Tailscale](https://tailscale.com/blog/meta-muse-ai-agent-tailscale) |

These are findings from documentation. Hermes was verified end to end in the dev environment on 2026-12-01 (v0.23.5): subscription, delivery, and run start. It subscribes only with an `https://` `public_url` and an existing `deliver` target such as `log`, and it unsubscribes with `delivery.url` alone. Beeper MCP returns short local chat IDs, which the bridge resolves to canonical IDs. Live account integration, Muse execution after side-chat delivery, and hosted connector reachability to the Tailnet need testing. Tailnet HTTPS serves clients with access to that network.

## Alternatives

An MCP Events-only design centralizes subscription management but leaves Grok Bot routine triggers and Muse Gadget delivery without a matching interface. Implementing a listener per service duplicates reconnect, deduplication, and unsubscribe behavior for the same chat. A shared listener and destination-specific adapters keep those behaviors consistent. Delivery acknowledgement and agent completion are separate facts.
