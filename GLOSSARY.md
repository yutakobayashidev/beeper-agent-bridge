# Beeper Agent Bridge

[日本語](docs/ja/glossary.md)

Deliver events from selected Beeper conversations to agents and automations.

## Language

**Beeper Host**:
The Beeper instance that owns the signed-in accounts and exposes their conversations.

**Monitored Chat**:
A conversation on a **Beeper Host** selected by at least one active **Subscription**.

**Message Event**:
An observation that a message was received or sent in a **Monitored Chat**.

**Subscription**:
A request to deliver selected kinds of **Message Event** for specified conversations to a **Receiver**.

**Receiver**:
The endpoint that accepts a **Delivery** for an agent or automation.

**Delivery**:
The transfer of one **Message Event** to the **Receiver** of one **Subscription**.
