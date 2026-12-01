---
status: proposed
---

# 0002 Centralize Beeper monitoring and delivery in the bridge

[日本語](../ja/adr/0002-event-delivery-pipeline.md)

The bridge owns Beeper monitoring and durable delivery to support the trigger paths in [ADR 0001](0001-agent-trigger-interfaces.md). Event ingestion, subscription matching, and delivery records live in one place. MCP Events receivers and other receivers share this pipeline. [ADR 0003](0003-agent-registered-subscriptions.md) covers how subscriptions are registered.

## Bridge scope

- Watch subscribed chats over WebSocket, reconcile after reconnects, suppress existing history, and deduplicate observed messages. Clients use standard Beeper MCP to discover chats and read context.
- Keep subscriptions, checkpoints, observed message identifiers, and per-subscription deliveries in a bridge-owned SQLite database. Record the observation and queue matching deliveries in the same transaction as the checkpoint advance. Handle failure and cancellation per delivery even when multiple receivers share an event.
- Use the event names `beeper.message.received` and `beeper.message.sent`, and select chats with `chatIds`. Provide MCP Events renewal and cancellation with signed callback verification. WebSocket reconciliation and MCP client replay are separate capabilities. Start without history replay. Hermes stores and resends only a cursor the server returned, so with the bridge returning `null`, renewals carry no cursor (verified live).
- Sending replies and managing reply drafts are out of scope. Agents do that through standard Beeper MCP. Keep the Beeper MCP proxy as a deployment example.

## Delivery outcomes

Reuse event IDs on retries to MCP Events and signed webhook receivers. Retry transient failures within a bound where receiver deduplication is verified. Where acknowledgement can be lost and duplicate starts cannot be ruled out, as with Grok Bot and Muse, record an unknown outcome and stop automatic retries. HTTP success records receiver acknowledgement. Agent completion is outside the delivery state.

Apply destination checks, TLS verification, and redirect rejection to MCP client-supplied callbacks. Callbacks on private networks require an operator-listed origin pinned to its addresses. Only Tailscale, RFC 1918, and IPv6 unique local addresses qualify; loopback and link-local never do. Receiver URLs written in the operator configuration are trusted by definition, so these rules do not apply to them and a receiver may sit on loopback on the same host. Read Grok Bot keys and Muse authorization from operator configuration. Event bodies and subscription arguments cannot select provider targets or credentials. Default to identifiers and necessary metadata. Enable message text per destination.

## Verification

1. With a test Beeper connection and receiver, exercise chat selection, reconnect catch-up, restart deduplication, and unsubscribe. Verify that cancelling or failing one of two subscriptions to the same chat leaves the other independent.
2. Test challenge, renewal, and unsubscribe with Dots and Hermes MCP Events. Verify signature acceptance and run initiation against Hermes's generic webhook route. Hermes MCP Events is verified through acceptance (HTTP 202), run start, and no duplicate run after a bridge restart.
3. Use explicitly configured test destinations and synthetic events to verify Grok Bot acknowledgement and Muse side-chat delivery. Simulate a lost response and verify that there is no automatic resend.

Leaving monitoring and delivery to each agent integration would duplicate watching and deduplication for every agent on the same chat, and each destination would implement reconnect catch-up separately. With one delivery record in the bridge, monitoring and catch-up happen once, and destination differences stay inside delivery adapters.
