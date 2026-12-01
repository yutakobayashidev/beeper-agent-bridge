---
status: proposed
---

# 0004 Deliver to Muse through a send-only gadget on the official SDK

[日本語](../ja/adr/0004-muse-send-only-gadget.md)

Muse cannot register MCP Events subscriptions and accepts no inbound connections from the tailnet ([ADR 0001](0001-agent-trigger-interfaces.md)). A separate service, `muse-link`, posts to a Muse side chat, and the bridge reaches it as a generic webhook with a bearer token and `Idempotency-Key`. `muse-link` extends the official Muse Gadget SDK's service (Apache-2.0, pinned by commit and archive hash) and registers no commands. It receives credentials once through Bluetooth LE pairing; the SDK then rotates the stored token.

## Considered options

- **Run the official SDK service as is:** it always registers `system.run`, `file.read`, and `file.write`, so Muse gets a shell on the machine. It also has no HTTP intake.
- **Use MuseKnock as is:** it depends on Cloudflare Workers and has no license. Its default authorization mints device tokens through Muse's private web login API. Its sending path reimplements the official SDK's API and registers no commands.
- **Skip Bluetooth with the private login API:** Muse can break it without notice, and passwords and verification codes would pass through our code. In the official flow, the signed-in app hands device tokens to the gadget over Bluetooth.

## Consequences

First-time pairing needs D-Bus access to BlueZ on a host with Bluetooth LE. On 2026-12-01 on a UM790-Pro (Intel AX210), pairing without root, registration with no commands, posting to a side chat, and deduplication by `Idempotency-Key` were verified. `muse-link` marks a notification whose outcome became uncertain after sending started as unknown and never resends it automatically.
