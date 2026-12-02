# beeper-agent-bridge

[日本語](docs/ja/README.md)

Start an AI agent when a new message arrives in a Beeper chat you chose. The agent finds the chat with Beeper's built-in MCP and subscribes to it through the bridge's MCP. The bridge watches Beeper and delivers each new message to the agent: as an MCP Events callback when the agent supports them, or as a webhook to a receiver you configure when it does not.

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

## What is in this repository

| Directory | Contents | How to run it |
| --- | --- | --- |
| [`bridge/`](bridge/) | The bridge: an MCP server written in TypeScript | Docker image `ghcr.io/yutakobayashidev/beeper-agent-bridge`, Nix package, or from source |
| [`muse-link/`](muse-link/) | A send-only Muse gadget in Python that posts events to a Muse side chat | Docker image `ghcr.io/yutakobayashidev/beeper-agent-bridge-muse-link` or Nix package |
| [`docker/`](docker/) | Docker Compose setup for running both next to Beeper | `docker compose` |
| [`nix/`](nix/) | Nix packages and a Home Manager module | Nix flake |
| [`examples/`](examples/) | A complete [Home Manager configuration](examples/home-manager/) and a [proxy for remote Beeper MCP access](examples/beeper-mcp-proxy/Caddyfile) | Copy and adapt |
| [`dev/`](dev/) | Disposable stack with Beeper Server, the bridge, and Hermes for development | [Development environment](docs/dev-environment.md) |

## Quick start with Docker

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

4. Add the bridge to your agent as an MCP server at `http://127.0.0.1:8787/mcp` with the header `Authorization: Bearer <contents of docker/.state/agent-token>`. Then follow the guide for your agent below.

[Running the bridge](docs/running.md) explains every file `setup.sh` writes and how to run with Nix or from source.

## Connect an agent

| Agent | How it receives events | Status | Guide |
| --- | --- | --- | --- |
| Hermes Agent | MCP Events | Verified | [Hermes Agent](docs/integrations.md#hermes-agent) |
| Muse | Webhook to muse-link, which posts to a side chat | Verified | [Muse](docs/integrations.md#muse) |
| Grok Bot | Webhook to a routine trigger | Not verified | [Grok Bot](docs/integrations.md#grok-bot) |
| ChatGPT Dots | MCP Events | Not verified | [ChatGPT Dots](docs/integrations.md#chatgpt-dots) |

## Run with Nix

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

[`examples/home-manager/`](examples/home-manager/) is a complete configuration that also runs Beeper Server. See [Nix and Home Manager](docs/running.md#nix-and-home-manager) for the options.

## Documentation

- [Running the bridge](docs/running.md): Docker, Nix, configuration, and environment variables
- [Beeper hosts](docs/beeper-hosts.md): setting up Beeper Desktop or Beeper Server
- [Agent integrations](docs/integrations.md): connecting each agent and network access
- [Event behavior](docs/events.md) · [Architecture](docs/architecture.md) · [Glossary](GLOSSARY.md) · [Development environment](docs/dev-environment.md)
- Design decisions: [agent trigger interfaces](docs/adr/0001-agent-trigger-interfaces.md) · [event delivery](docs/adr/0002-event-delivery-pipeline.md) · [subscription registration](docs/adr/0003-agent-registered-subscriptions.md) · [Muse delivery](docs/adr/0004-muse-send-only-gadget.md)
