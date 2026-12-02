<div align="center">

# 🌉 beeper-agent-bridge

**💬 New Beeper message → 🤖 your AI agent wakes up**

[![CI](https://github.com/yutakobayashidev/beeper-agent-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/yutakobayashidev/beeper-agent-bridge/actions/workflows/ci.yml)
[![Docker](https://github.com/yutakobayashidev/beeper-agent-bridge/actions/workflows/docker.yml/badge.svg)](https://github.com/yutakobayashidev/beeper-agent-bridge/actions/workflows/docker.yml)
[![GHCR](https://img.shields.io/badge/ghcr.io-images-2496ED?logo=docker&logoColor=white)](https://github.com/yutakobayashidev/beeper-agent-bridge/pkgs/container/beeper-agent-bridge)
[![Nix flake](https://img.shields.io/badge/Nix-flake-5277C3?logo=nixos&logoColor=white)](flake.nix)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow.svg)](LICENSE)
<br>
[![MCP Events](https://img.shields.io/badge/MCP-Events%20(SEP--3415)-8A2BE2)](docs/running.md#mcp-events-compatibility)
[![Beeper](https://img.shields.io/badge/Beeper-Desktop%20%7C%20Server-6C47FF)](docs/beeper-hosts.md)
[![TypeScript](https://img.shields.io/badge/TypeScript-bridge-3178C6?logo=typescript&logoColor=white)](bridge/)
[![Python](https://img.shields.io/badge/Python-muse--link-3776AB?logo=python&logoColor=white)](muse-link/)

[日本語](docs/ja/README.md)

</div>

Start an AI agent when a new message arrives in a Beeper chat you chose.

Beeper puts WhatsApp, Telegram, Signal, iMessage, Slack and other networks in one place, and its built-in MCP lets an agent read and send messages in all of them. But the agent acts only when you ask it to: nothing tells it that a message has just arrived. This bridge adds that missing push. You pick the chats; each new message in them wakes your agent, which reads the conversation through Beeper MCP and does what you told it to do for that chat.

## ✨ What you can do with it

- 📝 **Summarize and draft replies.** When a specific person or group writes to you, the agent summarizes what they said or drafts a reply for you to check.
- 🛠️ **Start work from a request.** When a message asks for something, the agent starts looking it up or doing the task, then reports back in the chat or wherever you told it to.
- 🚦 **Let an agent triage your notifications.** Subscribe only to the chats that matter, and let the agent decide which messages need you now and which can wait.

> [!NOTE]
> The bridge only delivers. It never replies by itself, and it watches only the chats an agent subscribed to. What the agent does with a message is up to the agent and the instructions you give it.

## ⚙️ How it works

The agent finds the chat with Beeper's built-in MCP and subscribes to it through the bridge's MCP. The bridge watches Beeper and delivers each new message to the agent: as an MCP Events callback when the agent supports them, or as a webhook to a receiver you configure when it does not.

```mermaid
flowchart LR
  beeper["Beeper Desktop or Beeper Server"]
  bridge["beeper-agent-bridge"]
  agent["Agent: Hermes, Muse, Grok Bot, ChatGPT Dots"]
  receiver["Webhook receiver, such as muse-link"]

  agent -->|"1. find a chat (Beeper MCP)"| beeper
  agent -->|"2. subscribe (bridge MCP)"| bridge
  beeper -->|"3. new message (WebSocket)"| bridge
  bridge -->|"4a. MCP Events callback"| agent
  bridge -->|"4b. webhook"| receiver
  receiver --> agent
```

## 📦 What is in this repository

| Directory | Contents | How to run it |
| --- | --- | --- |
| [`bridge/`](bridge/) | The bridge: an MCP server written in TypeScript | Docker image `ghcr.io/yutakobayashidev/beeper-agent-bridge`, Nix package, or from source |
| [`muse-link/`](muse-link/) | A send-only Muse gadget in Python that posts events to a Muse side chat | Docker image `ghcr.io/yutakobayashidev/beeper-agent-bridge-muse-link` or Nix package |
| [`docker/`](docker/) | Docker Compose setup for running both next to Beeper | `docker compose` |
| [`nix/`](nix/) | Nix packages, a Home Manager module, and a [configuration to copy](nix/home.nix) | Nix flake |
| [`examples/`](examples/) | A [proxy for remote Beeper MCP access](examples/beeper-mcp-proxy/Caddyfile) | Copy and adapt |
| [`dev/`](dev/) | Disposable stack with Beeper Server, the bridge, and Hermes for development | [Development environment](docs/dev-environment.md) |

## 🚀 Quick start with Docker

You need a Linux host with Docker and a signed-in Beeper on it: [Beeper Desktop](docs/beeper-hosts.md#beeper-desktop) with the Desktop API enabled, or [Beeper Server](docs/beeper-hosts.md#beeper-server).

1. Clone the repository and create the secrets and configuration. Add `--muse` to also set up muse-link.

   ```sh
   git clone https://github.com/yutakobayashidev/beeper-agent-bridge
   cd beeper-agent-bridge
   docker/setup.sh
   ```

2. Save the Beeper Desktop API token to `docker/.state/beeper-token`. In Beeper Desktop, create it under **Settings → Developers**. For Beeper Server, see [Beeper hosts](docs/beeper-hosts.md#beeper-server).
3. Start the bridge.

   ```sh
   docker compose -f docker/compose.yaml up -d
   ```

4. Connect your agent, following its guide under [Connect an agent](#-connect-an-agent). An agent on the same host uses `http://127.0.0.1:8787/mcp` with the header `Authorization: Bearer <contents of docker/.state/agent-token>`.

[Running the bridge](docs/running.md) explains every file `setup.sh` writes and how to run with Nix or from source.

## 🤖 Connect an agent

Each guide covers both sides: the bridge configuration and what to set on the agent.

| Agent | How it receives events | What you set up on the agent's side | Status |
| --- | --- | --- | --- |
| [Hermes Agent](docs/integrations.md#hermes-agent) | MCP Events | Two MCP servers and the webhook platform in `config.yaml`, and an HTTPS URL for the webhook | ✅ Verified |
| [Muse](docs/integrations.md#muse) | Webhook to muse-link, which posts to a side chat | muse-link pairing, Muse's Tailscale integration, a custom connector | ✅ Verified |
| [Grok Bot](docs/integrations.md#grok-bot) | Webhook to a routine trigger | A routine with a webhook trigger, the Tailscale plugin, a custom connector | 🧪 Not verified |
| [ChatGPT Dots](docs/integrations.md#chatgpt-dots) | MCP Events | An OpenAI Secure MCP Tunnel with `tunnel-client`, a ChatGPT plugin | 🧪 Not verified |

An agent on another machine cannot reach the bridge on loopback. [Network access](docs/integrations.md#network-access) shows how to publish the bridge and Beeper MCP on a tailnet with Tailscale Serve, how to allow callbacks to a tailnet address, and where the Secure MCP Tunnel fits.

## ❄️ Run with Nix

The flake provides the packages `beeper-agent-bridge` and `muse-link` and the Home Manager module `homeManagerModules.default`, which runs both as user services.

```nix
{
  imports = [ inputs.beeper-agent-bridge.homeManagerModules.default ];
  services.beeper-agent-bridge = {
    enable = true;
    beeperTokenFile = config.sops.secrets.beeper-token.path;
    configFile = config.sops.templates."beeper-agent-bridge.json".path;
  };
}
```

See [Nix and Home Manager](docs/running.md#nix-and-home-manager) for the options and for running Beeper Server the same way.

## 📚 Documentation

- [Running the bridge](docs/running.md): Docker, Nix, configuration, and environment variables
- [Beeper hosts](docs/beeper-hosts.md): setting up Beeper Desktop or Beeper Server
- [Agent integrations](docs/integrations.md): connecting each agent
- [Network access](docs/integrations.md#network-access): tailnet, callbacks, and the Secure MCP Tunnel
- [Event behavior](docs/events.md) · [Architecture](docs/architecture.md) · [Glossary](GLOSSARY.md) · [Development environment](docs/dev-environment.md)
- Design decisions: [agent trigger interfaces](docs/adr/0001-agent-trigger-interfaces.md) · [event delivery](docs/adr/0002-event-delivery-pipeline.md) · [subscription registration](docs/adr/0003-agent-registered-subscriptions.md) · [Muse delivery](docs/adr/0004-muse-send-only-gadget.md)
