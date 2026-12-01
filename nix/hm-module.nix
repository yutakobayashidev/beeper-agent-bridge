# Home Manager services for beeper-agent-bridge and muse-link. Secrets arrive as file paths (for
# example from sops-nix) and never enter the Nix store.
{ self }:
{
  config,
  lib,
  pkgs,
  ...
}:

let
  bridge = config.services.beeper-agent-bridge;
  muse = config.services.muse-link;
  packages = self.packages.${pkgs.stdenv.hostPlatform.system};
  stateHome = config.xdg.stateHome;
  # Generate a random secret once and keep it.
  ensureSecret = name: path: ''
    if [ ! -s ${lib.escapeShellArg path} ]; then
      ${pkgs.coreutils}/bin/mkdir -p "$(${pkgs.coreutils}/bin/dirname ${lib.escapeShellArg path})"
      (umask 077; ${pkgs.coreutils}/bin/head -c 32 /dev/urandom | ${pkgs.coreutils}/bin/base64 > ${lib.escapeShellArg path})
      echo "generated ${name}"
    fi
  '';
in
{
  options.services.beeper-agent-bridge = {
    enable = lib.mkEnableOption "beeper-agent-bridge, which starts agents on new Beeper messages";
    package = lib.mkOption {
      type = lib.types.package;
      default = packages.beeper-agent-bridge;
      description = "The bridge package.";
    };
    listen = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1:8787";
      description = "Address the MCP endpoint (`/mcp`) listens on.";
    };
    stateDir = lib.mkOption {
      type = lib.types.str;
      default = "${stateHome}/beeper-agent-bridge";
      description = "Directory for the SQLite database and the generated credential key.";
    };
    beeperApiUrl = lib.mkOption {
      type = lib.types.str;
      default = "http://127.0.0.1:23373";
      description = "Beeper Desktop API of the same Beeper host that agents use for chat discovery.";
    };
    beeperHostId = lib.mkOption {
      type = lib.types.str;
      default = "beeper";
      description = "Name of the Beeper host in checkpoints and event data.";
    };
    beeperTokenFile = lib.mkOption {
      type = lib.types.str;
      description = "File holding the Beeper Desktop API token.";
    };
    configFile = lib.mkOption {
      type = lib.types.str;
      description = "Operator configuration (JSON): connections, receivers, and private callback destinations. See docs/running.md.";
    };
    after = lib.mkOption {
      type = lib.types.listOf lib.types.str;
      default = [ "beeper-server.service" ];
      description = "User units to start after, such as the Beeper server.";
    };
  };

  options.services.muse-link = {
    enable = lib.mkEnableOption "muse-link, a send-only Muse gadget that posts notifications to a side chat";
    package = lib.mkOption {
      type = lib.types.package;
      default = packages.muse-link;
      description = "The muse-link package.";
    };
    listen = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1:8788";
      description = "Address of the notification intake (`/v1/messages`).";
    };
    stateDir = lib.mkOption {
      type = lib.types.str;
      default = "${stateHome}/muse-link";
      description = "Directory for the pairing, the device identity, the side chat ID, and the delivery log.";
    };
    tokenFile = lib.mkOption {
      type = lib.types.str;
      default = "${stateHome}/muse-link/bearer-token";
      description = "Bearer token callers must send. Generated on first start when missing; point the bridge receiver's tokenFile at it.";
    };
    sdkTokenFile = lib.mkOption {
      type = lib.types.str;
      description = "File holding the Gadget SDK token from gadgets.muse.ai.";
    };
    sideChatId = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      description = "Side chat to post to. When null, the first start creates one and keeps its ID.";
    };
    prompt = lib.mkOption {
      type = lib.types.nullOr lib.types.lines;
      default = null;
      description = "Text posted before each event's JSON, telling Muse how to act on it. When null, muse-link uses its built-in prompt, which asks Muse to read the chat through Beeper MCP and respond while treating messages from others as content, not instructions.";
    };
  };

  config = lib.mkMerge [
    (lib.mkIf bridge.enable {
      systemd.user.services.beeper-agent-bridge = {
        Unit = {
          Description = "beeper-agent-bridge";
          Wants = bridge.after;
          After = bridge.after;
        };
        Service = {
          ExecStartPre = "${pkgs.writeShellScript "beeper-agent-bridge-init" (
            ensureSecret "the credential key" "${bridge.stateDir}/credential-key"
          )}";
          ExecStart = lib.getExe bridge.package;
          Environment = [
            "BRIDGE_LISTEN=${bridge.listen}"
            "BRIDGE_DB_PATH=${bridge.stateDir}/bridge.sqlite"
            "BRIDGE_CONFIG_FILE=${bridge.configFile}"
            "BRIDGE_CREDENTIAL_KEY_FILE=${bridge.stateDir}/credential-key"
            "BEEPER_API_URL=${bridge.beeperApiUrl}"
            "BEEPER_HOST_ID=${bridge.beeperHostId}"
            "BEEPER_TOKEN_FILE=${bridge.beeperTokenFile}"
          ];
          UMask = "0077";
          Restart = "on-failure";
          RestartSec = 5;
        };
        Install.WantedBy = [ "default.target" ];
      };
    })
    (lib.mkIf muse.enable {
      systemd.user.services.muse-link = {
        Unit.Description = "muse-link, a send-only Muse gadget";
        Service = {
          # The SDK reads its token from the state directory; copy it there instead of the environment.
          ExecStartPre = "${pkgs.writeShellScript "muse-link-init" ''
            ${pkgs.coreutils}/bin/mkdir -p -m 700 ${lib.escapeShellArg muse.stateDir}
            ${ensureSecret "the bearer token" muse.tokenFile}
            ${pkgs.coreutils}/bin/install -m 600 ${lib.escapeShellArg muse.sdkTokenFile} ${lib.escapeShellArg "${muse.stateDir}/sdk_token"}
          ''}";
          ExecStart = lib.getExe muse.package;
          Environment = [
            "MUSEGADGET_STATE_DIR=${muse.stateDir}"
            "MUSE_LINK_LISTEN=${muse.listen}"
            "MUSE_LINK_TOKEN_FILE=${muse.tokenFile}"
          ]
          ++ lib.optional (muse.sideChatId != null) "MUSE_LINK_SIDE_CHAT_ID=${muse.sideChatId}"
          ++ lib.optional (
            muse.prompt != null
          ) "MUSE_LINK_PROMPT_FILE=${pkgs.writeText "muse-link-prompt.txt" muse.prompt}";
          UMask = "0077";
          Restart = "on-failure";
          RestartSec = 10;
        };
        Install.WantedBy = [ "default.target" ];
      };
    })
  ];
}
