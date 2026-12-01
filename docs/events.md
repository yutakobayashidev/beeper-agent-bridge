# Event behavior

[日本語](ja/events.md)

The bridge stores its own subscriptions, checkpoints, and pending deliveries. Sending replies is left to agents through standard Beeper MCP.

Each subscription selects specific `chatIds` on the configured Beeper host. The bridge watches the union of chats across active subscriptions and dispatches each event only to matching receivers.

- `beeper.message.received` observes new incoming messages. Use it for an agent that may reply to the same chat.
- `beeper.message.sent` is a separate opt-in for outgoing messages observed by Beeper. Delivery of this event does not establish whether a recipient received the message.
- An existing chat history establishes where monitoring begins. A reconnect reconciles messages since the saved checkpoint. Persist queued events before advancing the checkpoint.
- Repeated delivery attempts use the same event ID. A receiver can deduplicate on that ID before starting work. Expired or cancelled subscriptions stop receiving deliveries.

MCP Events provides discovery, subscribe, refresh, and unsubscribe, with signed callback verification and delivery. Agents without MCP Events register the same chat selection through the subscription tools, and the bridge posts the event JSON to the webhook receiver bound to their connection. It is the MCP Events delivery body without `cursor` ([agent integrations](integrations.md#grok-bot)). The event carries an excerpt of at most 1000 characters; the agent reads further context through Beeper.

## Check the boundaries

1. Subscribe two receivers to the same chat and another receiver to a different chat. A new message should reach only the first two receivers.
2. Stop one of the first two subscriptions. Confirm the other still receives new messages. Remove the last subscription and confirm the chat leaves the watch set.
3. Interrupt the connection, then reconnect. A missed new message should be delivered with its stable ID. An existing message from before the subscription should never start a run.
4. Have an agent reply to the watched chat. An incoming-only subscription should stay quiet for that reply.

[Delivery design](adr/0002-event-delivery-pipeline.md)
