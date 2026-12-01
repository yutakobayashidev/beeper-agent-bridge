{
  description = "A Nix-flake-based Node.js development environment";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  # Package definitions only; Beeper's binaries are fetched with the hashes pinned there.
  inputs.nur-packages = {
    url = "github:yutakobayashidev/nur-packages";
    flake = false;
  };

  outputs =
    {
      self,
      nixpkgs,
      nur-packages,
      ...
    }:

    let
      supportedSystems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forEachSupportedSystem =
        f: nixpkgs.lib.genAttrs supportedSystems (system: f system nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forEachSupportedSystem (
        system: pkgs:
        let
          corepackShims = pkgs.runCommand "corepack-shims" { nativeBuildInputs = [ pkgs.nodejs ]; } ''
            mkdir -p $out/bin
            corepack enable --install-directory $out/bin
          '';
        in
        {
          default = pkgs.mkShellNoCC {
            packages = [
              pkgs.nodejs
              corepackShims
            ];
          };
        }
      );

      # A local-only Beeper Server image for the dev compose setup. Beeper's binaries are unfree,
      # so build it on the machine that runs it and do not push it to a registry.
      packages.x86_64-linux =
        let
          pkgs = import nixpkgs {
            system = "x86_64-linux";
            config.allowUnfreePredicate =
              pkg:
              builtins.elem (nixpkgs.lib.getName pkg) [
                "beeper-server"
                "beeper-cli"
                "beeper-cli-unwrapped"
              ];
          };
          beeper-server = pkgs.callPackage "${nur-packages}/pkgs/beeper-server" { };
          # bubblewrap cannot create namespaces inside a container, so ship the CLI's prebuilt
          # binary unchanged and give the image the standard loader path it expects. Patching the
          # binary or launching it through the loader breaks Bun, which reads its embedded script
          # from /proc/self/exe.
          beeper-cli = pkgs.callPackage "${nur-packages}/pkgs/beeper-cli" {
            buildFHSEnv =
              { name, runScript, ... }:
              pkgs.runCommand name { } "install -Dm755 ${runScript} $out/bin/${name}";
          };
        in
        {
          inherit beeper-server beeper-cli;
          beeper-agent-bridge = pkgs.callPackage ./nix/bridge.nix { };
          muse-link = pkgs.callPackage ./nix/muse-link.nix { };
          beeper-server-image = pkgs.dockerTools.buildLayeredImage {
            name = "beeper-agent-bridge/beeper-server";
            tag = "dev";
            contents = [
              beeper-server
              beeper-cli
              pkgs.cacert
              pkgs.bashInteractive
              pkgs.coreutils
              pkgs.gnutar
              pkgs.gzip
              pkgs.curl
              pkgs.sqlite
              pkgs.dockerTools.fakeNss
            ];
            extraCommands = ''
              mkdir -p data tmp lib64
              chmod 1777 tmp
              ln -s ${pkgs.glibc}/lib/ld-linux-x86-64.so.2 lib64/ld-linux-x86-64.so.2
            '';
            config = {
              Cmd = [
                "beeper-server"
                "--host=0.0.0.0"
                "--port=23373"
                "--data-dir=/data"
              ];
              Env = [
                "SSL_CERT_FILE=/etc/ssl/certs/ca-bundle.crt"
                "HOME=/data"
              ];
              ExposedPorts."23373/tcp" = { };
              Volumes."/data" = { };
            };
          };
        };

      homeManagerModules.default = import ./nix/hm-module.nix { inherit self; };

      formatter = forEachSupportedSystem (_: pkgs: pkgs.nixfmt-tree);
    };
}
