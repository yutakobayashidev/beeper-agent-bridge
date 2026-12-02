#!/usr/bin/env bash
# Create the secrets and the configuration for docker/compose.yaml. Re-running keeps existing files.
# Usage: docker/setup.sh [--muse]
set -euo pipefail
cd "$(dirname "$0")"
umask 077
muse=false
[[ "${1:-}" == "--muse" ]] && muse=true

mkdir -p .state/data
secret() { [[ -s ".state/$1" ]] || head -c 32 /dev/urandom | base64 | tr -d '/+=' > ".state/$1"; }
[[ -s .state/credential-key ]] || head -c 32 /dev/urandom | base64 > .state/credential-key
secret agent-token
$muse && secret muse-connection-token && secret muse-link-token

if [[ ! -f .env ]]; then
  # The container must run as the owner of .state. Under rootless Docker, root in the container is
  # that user; otherwise it is the same UID and GID.
  if docker info -f '{{.SecurityOptions}}' 2>/dev/null | grep -q rootless; then ids=(0 0); else ids=("$(id -u)" "$(id -g)"); fi
  printf 'HOST_UID=%s\nHOST_GID=%s\n# Gadget SDK token from https://gadgets.muse.ai/settings/sdk-tokens (muse-link only).\nMUSE_SDK_TOKEN=\n' \
    "${ids[@]}" > .env
fi

digest() { printf %s "$(cat ".state/$1")" | sha256sum | cut -d" " -f1; }
if [[ ! -f .state/config.json ]]; then
  connections="{ \"id\": \"agent\", \"tokenSha256\": \"$(digest agent-token)\" }"
  if $muse; then
    connections+=",
    {
      \"id\": \"muse\",
      \"tokenSha256\": \"$(digest muse-connection-token)\",
      \"receiver\": {
        \"type\": \"webhook\",
        \"url\": \"http://127.0.0.1:8788/v1/messages\",
        \"tokenFile\": \"/state/muse-link-token\",
        \"idempotent\": true
      }
    }"
  fi
  printf '{\n  "connections": [\n    %s\n  ]\n}\n' "$connections" > .state/config.json
fi

echo "Wrote docker/.state and docker/.env."
[[ -s .state/beeper-token ]] || echo "Next: save the Beeper Desktop API token to docker/.state/beeper-token."
