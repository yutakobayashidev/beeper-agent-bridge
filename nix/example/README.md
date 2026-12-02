# Home Manager example

A complete setup for one x86_64 Linux machine: Beeper Server, the bridge, and (commented out) muse-link, all as systemd user services.

1. Copy `flake.nix` and `home.nix`, or merge `home.nix` into your own Home Manager configuration. Set `home.username` and `home.homeDirectory`.
2. Create an agent token and put its SHA-256 in `tokenSha256`. Give the token itself only to the agent.

   ```sh
   TOKEN="$(head -c 32 /dev/urandom | base64 | tr -d '/+=')"
   printf %s "$TOKEN" | sha256sum
   ```

3. Apply it. The bridge keeps restarting until step 5 provides the Beeper token.

   ```sh
   home-manager switch --flake .#example
   ```

4. Sign Beeper in from a terminal on the machine.

   ```sh
   beeper-cli setup --remote http://127.0.0.1:23373 --target headless --email YOUR_EMAIL
   ```

5. Write the Beeper token where `beeperTokenFile` points, without printing it. The bridge picks it up on its next restart.

   ```sh
   (umask 077; sqlite3 -readonly ~/.local/state/beeper-server/account.db \
     'SELECT access_token FROM account LIMIT 1' > ~/.local/state/beeper-agent-bridge/beeper-token)
   ```

6. Add `http://127.0.0.1:8787/mcp` to your agent with `Authorization: Bearer <token>`, then follow [agent integrations](../../docs/integrations.md).

Run `loginctl enable-linger` if the services should keep running after you log out. [Running the bridge](../../docs/running.md#nix-and-home-manager) lists the module's options.
