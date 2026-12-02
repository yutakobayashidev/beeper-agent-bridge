# A complete setup on one machine: Beeper Server, the bridge, and optionally muse-link.
{
  config,
  pkgs,
  beeper-agent-bridge,
  ...
}:

let
  # Beeper's binaries are unfree; the bridge flake packages them for x86_64-linux.
  beeper = beeper-agent-bridge.packages.${pkgs.stdenv.hostPlatform.system};
  stateHome = config.xdg.stateHome;
in
{
  home.username = "alice";
  home.homeDirectory = "/home/alice";
  home.stateVersion = "25.11";

  # 1. Beeper Server. Sign in once with `beeper-cli setup --remote http://127.0.0.1:23373`.
  home.packages = [ beeper.beeper-cli ];
  systemd.user.services.beeper-server = {
    Unit.Description = "Beeper Server";
    Service = {
      ExecStart = "${beeper.beeper-server}/bin/beeper-server --host=127.0.0.1 --port=23373 --data-dir=${stateHome}/beeper-server";
      UMask = "0077";
      Restart = "on-failure";
      RestartSec = 5;
    };
    Install.WantedBy = [ "default.target" ];
  };

  # 2. The bridge. It starts after beeper-server.service and listens on 127.0.0.1:8787.
  services.beeper-agent-bridge = {
    enable = true;
    # Write the token here after sign-in; see docs/beeper-hosts.md. With sops-nix, use
    # config.sops.secrets.<name>.path instead.
    beeperTokenFile = "${stateHome}/beeper-agent-bridge/beeper-token";
    # The configuration holds only SHA-256 digests of agent tokens, so it may live in the Nix
    # store. Create a token and its digest with:
    #   TOKEN="$(head -c 32 /dev/urandom | base64 | tr -d '/+=')"; printf %s "$TOKEN" | sha256sum
    configFile = "${pkgs.writeText "beeper-agent-bridge.json" (
      builtins.toJSON {
        connections = [
          {
            id = "agent";
            tokenSha256 = "0000000000000000000000000000000000000000000000000000000000000000";
          }
          # Muse: events go to muse-link, enabled below.
          # {
          #   id = "muse";
          #   tokenSha256 = "<SHA-256 of the Muse token>";
          #   receiver = {
          #     type = "webhook";
          #     url = "http://127.0.0.1:8788/v1/messages";
          #     tokenFile = config.services.muse-link.tokenFile;
          #     idempotent = true;
          #   };
          # }
        ];
      }
    )}";
  };

  # 3. Muse only: a send-only gadget that posts events to a Muse side chat.
  # services.muse-link = {
  #   enable = true;
  #   # Gadget SDK token from https://gadgets.muse.ai/settings/sdk-tokens
  #   sdkTokenFile = "${stateHome}/muse-link/sdk-token-source";
  # };
}
