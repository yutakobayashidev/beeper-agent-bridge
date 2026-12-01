# beeper-agent-bridge

[日本語](docs/ja/README.md)

Trigger AI agents and automations when new messages arrive in selected Beeper chats. Use Beeper's built-in MCP to find a chat, then subscribe to its message events for delivery to Dots, Hermes Agent, or a Muse integration.

This repository currently contains setup guides and examples. The event bridge implementation is planned.

## Choose a Beeper host

| Host | When to use it | Setup |
| --- | --- | --- |
| Beeper Desktop | A signed-in desktop can stay online and you can approve OAuth in its UI. | [Desktop setup](docs/beeper-hosts.md#beeper-desktop) |
| Beeper Server | You want a native headless service with persistent state. | [Server setup](docs/beeper-hosts.md#beeper-server) · [Nix example](examples/nix/beeper-server.nix) |
| BeeperBox | You want Docker and can use noVNC for initial sign-in. | [BeeperBox setup](docs/beeper-hosts.md#beeperbox) · [Docker example](examples/docker/compose.yaml) |

## Route events to an agent

1. Use a Beeper MCP connection to find the conversation and copy its `chatId`.
2. Subscribe to new messages for that ID. The agent registers the subscription through the bridge's MCP. Agents without MCP Events use a registration tool, and the operator binds each connection to its receiver.
3. The bridge observes the selected conversation over Beeper's WebSocket and sends the event to the subscriber. The agent can fetch the conversation from Beeper when it needs more context.

See [agent integrations and network access](docs/integrations.md), [event behavior](docs/events.md), and the [glossary](GLOSSARY.md).

[Architecture decisions](docs/adr/0001-agent-trigger-interfaces.md) · [Event delivery](docs/adr/0002-event-delivery-pipeline.md) · [Subscription registration](docs/adr/0003-agent-registered-subscriptions.md)
