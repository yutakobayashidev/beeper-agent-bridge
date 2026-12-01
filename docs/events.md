# Event behavior

[日本語](ja/events.md)

The planned implementation extracts the Beeper listener and MCP Events behavior from Ori. The bridge needs its own subscription, checkpoint, and delivery storage. Ori's activity events and reply-draft state belong to Ori.

Each subscription selects specific `chatIds` on the configured Beeper host. The bridge watches the union of chats across active subscriptions and dispatches each event only to matching receivers.

- `beeper.message.received` observes new incoming messages. Use it for an agent that may reply to the same chat.
- `beeper.message.sent` is a separate opt-in for outgoing messages observed by Beeper. Delivery of this event does not establish whether a recipient received the message.
- An existing chat history establishes where monitoring begins. A reconnect reconciles messages since the saved checkpoint. Persist queued events before advancing the checkpoint.
- Repeated delivery attempts use the same event ID. A receiver can deduplicate on that ID before starting work. Expired or cancelled subscriptions stop receiving deliveries.

MCP Events provides discovery, subscribe, refresh, and unsubscribe, with signed callback verification and delivery. A configured Webhook can use the same chat selection for receivers with their own trigger API. Its registration interface and payload format are open design details. Send only the fields each receiver needs, and let the agent look up additional context through Beeper.

## Check the boundaries

1. Subscribe two receivers to the same chat and another receiver to a different chat. A new message should reach only the first two receivers.
2. Stop one of the first two subscriptions. Confirm the other still receives new messages. Remove the last subscription and confirm the chat leaves the watch set.
3. Interrupt the connection, then reconnect. A missed new message should be delivered with its stable ID. An existing message from before the subscription should never start a run.
4. Have an agent reply to the watched chat. An incoming-only subscription should stay quiet for that reply.

[Ori event contract](https://github.com/yutakobayashidev/ori/blob/main/docs/beeper-mcp-events.md)
