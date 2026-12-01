{
  lib,
  stdenv,
  nodejs_24,
  pnpm_11,
  fetchPnpmDeps,
  pnpmConfigHook,
  python3,
  makeWrapper,
}:

stdenv.mkDerivation (finalAttrs: {
  pname = "beeper-agent-bridge";
  version = "0.0.0";

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../package.json
      ../pnpm-lock.yaml
      ../pnpm-workspace.yaml
      ../tsconfig.json
      ../vite.config.ts
      ../src
      ../drizzle
    ];
  };

  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs) pname version src;
    pnpm = pnpm_11;
    fetcherVersion = 5;
    hash = "sha256-K/dbgF03fpQLrTfBFbISEnPRJn2vYfMf8CSKw2zswPw=";
  };

  nativeBuildInputs = [
    nodejs_24
    pnpm_11
    pnpmConfigHook
    python3
    makeWrapper
  ];

  buildPhase = ''
    runHook preBuild
    # Build the native SQLite binding against this Node instead of downloading a prebuilt one.
    export npm_config_nodedir=${nodejs_24}
    pnpm rebuild better-sqlite3
    pnpm build
    pnpm prune --prod --ignore-scripts
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out/lib/beeper-agent-bridge
    cp -r dist drizzle node_modules package.json $out/lib/beeper-agent-bridge/
    makeWrapper ${lib.getExe nodejs_24} $out/bin/beeper-agent-bridge \
      --add-flags $out/lib/beeper-agent-bridge/dist/main.mjs \
      --set BRIDGE_MIGRATIONS_DIR $out/lib/beeper-agent-bridge/drizzle
    runHook postInstall
  '';

  meta = {
    description = "Start AI agents when new messages arrive in selected Beeper chats";
    license = lib.licenses.mit;
    mainProgram = "beeper-agent-bridge";
    platforms = lib.platforms.linux;
  };
})
