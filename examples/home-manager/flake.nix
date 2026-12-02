{
  description = "Beeper Server and beeper-agent-bridge as Home Manager user services";

  inputs = {
    beeper-agent-bridge.url = "github:yutakobayashidev/beeper-agent-bridge";
    nixpkgs.follows = "beeper-agent-bridge/nixpkgs";
    home-manager = {
      url = "github:nix-community/home-manager";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      nixpkgs,
      home-manager,
      beeper-agent-bridge,
      ...
    }:
    {
      # Apply with: home-manager switch --flake .#example
      homeConfigurations.example = home-manager.lib.homeManagerConfiguration {
        pkgs = nixpkgs.legacyPackages.x86_64-linux;
        extraSpecialArgs = { inherit beeper-agent-bridge; };
        modules = [
          beeper-agent-bridge.homeManagerModules.default
          ./home.nix
        ];
      };
    };
}
