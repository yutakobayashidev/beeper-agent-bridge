---
status: proposed
---

# 0003 Agents register subscriptions, and the connection selects the receiver

[日本語](../ja/adr/0003-agent-registered-subscriptions.md)

Every agent registers its own subscriptions through the bridge's MCP. The agent explores conversations with standard Beeper MCP and passes the `chatId` values it wants watched to the bridge. Agents that support MCP Events use `events/subscribe`. Agents without MCP Events get a tool for registering subscriptions. Dots reaches the bridge's MCP on the tailnet through Secure MCP Tunnel, Grok Bot through its Tailscale plugin, and Muse through its Tailscale integration and a custom connector. Hermes connects directly from its own environment.

For agents without MCP Events, subscription arguments cannot specify the receiver. The operator binds a receiver to each agent connection (a Grok Bot routine URL and key, or a Muse Gadget), and the bridge selects the receiver from the connection that registered the subscription. The registration tool accepts only `chatIds` and event types. MCP Events callbacks are client-specified by the protocol, so the destination checks in [ADR 0002](0002-event-delivery-pipeline.md) protect them.

## Considered options

- **The operator defines subscriptions in configuration:** Agents cannot choose chats, and every change to the watched set needs operator work. Subscriptions split into two kinds, and delivery records branch accordingly.
- **Tool arguments specify the receiver:** If instructions planted in a message lead an agent into a bad call, notifications could go to an arbitrary URL. Binding the receiver to the connection limits a bad call to changing which chats are watched.

## Consequences

A leaked agent connection credential lets its holder send notifications for any chat to the bound receiver. Whether to limit the chats each connection can watch is an implementation decision.
