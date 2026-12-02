# beeper-agent-bridge

The bridge server. It watches Beeper chats that agents subscribed to and delivers each new message as an MCP Events callback or to an operator-configured webhook receiver. See the [repository README](../README.md) for the overview.

```sh
docker run --network host \
  -e BRIDGE_CONFIG_FILE=/state/config.json \
  -e BRIDGE_CREDENTIAL_KEY_FILE=/state/credential-key \
  -e BRIDGE_DB_PATH=/state/data/bridge.sqlite \
  -e BEEPER_TOKEN_FILE=/state/beeper-token \
  -e BRIDGE_LISTEN=127.0.0.1:8787 \
  -v "$PWD/docker/.state:/state" \
  ghcr.io/yutakobayashidev/beeper-agent-bridge:latest
```

[`docker/compose.yaml`](../docker/compose.yaml) runs the same thing, and `docker/setup.sh` creates the files under `docker/.state`. The image runs as the `node` user, so `/state` must be readable by it, or set `--user` to the owner of the directory. The Nix package is `packages.<system>.beeper-agent-bridge` in the repository flake.

The bridge serves MCP at `/mcp`. Agents authenticate with a bearer token whose SHA-256 is in the configuration file. [Running the bridge](../docs/running.md) lists the environment variables and the configuration file format.

## Development

```sh
pnpm install
pnpm test
pnpm typecheck
pnpm lint
```

`pnpm db:generate` writes a migration to `drizzle/` after a change to `src/storage/schema.ts`. To run the bridge with Beeper Server and Hermes in containers, see the [development environment](../docs/dev-environment.md).
