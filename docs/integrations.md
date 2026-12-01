# Agent integrations

[日本語](ja/integrations.md)

Beeper MCP access and event delivery are separate connections. Connect each agent to an authorized Beeper MCP to discover chat IDs and read context. Connect the bridge to the agent's event receiver to trigger work.

| Agent | Event path | Network access |
| --- | --- | --- |
| ChatGPT Dots | Dots discovers and manages a subscription through MCP Events. The bridge sends signed events to the callback registered by Dots. | Publish the MCP server to ChatGPT through OpenAI Secure Tunnel. The bridge needs outbound HTTPS to the callback. |
| Hermes Agent | Enable `events: true` on the bridge's MCP server entry. Hermes registers a Webhook callback through its running gateway. | The bridge must be able to reach the HTTPS callback. For a private deployment, allow the exact Tailnet origin and IP in the bridge's configuration. |
| Muse | A receiver accepts an event and forwards it to the chosen Muse side chat through the Gadget SDK path. MCP Events is not available. | The bridge sends to a receiver on the Tailnet, and the receiver sends outbound to Muse. Muse accepts no inbound connections from the Tailnet. |
| Grok Bot (optional recipe) | The bridge posts directly to a Grok Bot routine's Webhook trigger. MCP Events is not yet supported. | The bridge needs outbound HTTPS to the issued URL. Grok Bot joins the Tailnet only when the routine reads context through Beeper MCP. |

## Dots

Connect the bridge as a plugin via [OpenAI Secure Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels). In a Dots context, ask it to subscribe to `beeper.message.received` with the chat ID you selected. Verify discovery, callback challenge, a real event, then unsubscribe. If Dots also needs to fetch chat context, provide its Beeper MCP connection separately. [OpenAI MCP Events](https://developers.openai.com/plugins/build/mcp-events)

## Hermes Agent

Configure the bridge separately from the standard Beeper MCP. Enable Webhooks in the gateway and configure the callback base URL according to the installed Hermes version. Example fragment for the bridge MCP entry:

```yaml
mcp_servers:
  beeper_bridge:
    url: https://bridge.example.test/mcp
    events: true
```

Use the Hermes MCP Events subscription flow, select one chat, and check that the gateway lists the resulting Webhook route. Add whichever client authentication your bridge deployment requires. [Hermes MCP Events documentation](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/mcp.md#mcp-events)

## Muse and Grok Bot

The Muse example will use a receiver that verifies the bridge's Webhook and passes a notification to a selected Muse side chat. The MuseKnock write-up is a reference for investigating the authorization and delivery flow. The integration design calls for its own receiver. Treat message text as external data, and use the receiver's configured destination when constructing the notification. [Muse Gadget SDK](https://github.com/facebookincubator/muse-gadget-sdk) · [MuseKnock technical write-up](https://zenn.dev/codehex/articles/33bc6ee330b880)

The Grok Bot routine recipe is exploratory. Verify trigger availability and callback details before sending any chat data. Verify that the bridge reaches the Muse receiver over the Tailnet, and that it can send outbound HTTPS to the issued Grok Bot URL.

Hermes also supports [operator-configured inbound webhooks](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/webhooks). Grok Bot's [official routine guide](https://docs.x.ai/grok-bot/skills-routines-and-automations) documents the bearer-authenticated trigger. See [ADR 0001](adr/0001-agent-trigger-interfaces.md) for the interface survey and verification status.
