#!/usr/bin/env bash
# Create the dev environment's local secrets once. Re-running keeps existing files.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
mkdir -p .state
# Hermes takes ownership of the mounted copy, so replace it instead of writing through it.
rm -f .state/hermes-config.yaml && cp hermes-config.yaml .state/hermes-config.yaml
[[ -f .state/muse-link-token ]] || head -c 32 /dev/urandom | base64 | tr -d '/+=' > .state/muse-link-token
[[ -f .state/credential-key ]] || head -c 32 /dev/urandom | base64 > .state/credential-key
# The connection Muse uses for subscription tools; its events go to muse-link.
[[ -f .state/muse-connection-token ]] || head -c 32 /dev/urandom | base64 | tr -d '/+=' > .state/muse-connection-token
if [[ ! -f .env ]]; then
  token=$(head -c 32 /dev/urandom | base64 | tr -d '/+=')
  sed "s|^BRIDGE_HERMES_TOKEN=.*|BRIDGE_HERMES_TOKEN=$token|" .env.example > .env
fi
digest() { printf %s "$1" | sha256sum | cut -d' ' -f1; }
hermes=$(digest "$(sed -n 's/^BRIDGE_HERMES_TOKEN=//p' .env)")
muse=$(digest "$(cat .state/muse-connection-token)")
cat > .state/bridge-config.json <<JSON
{
  "connections": [
    { "id": "hermes", "tokenSha256": "$hermes" },
    {
      "id": "muse",
      "tokenSha256": "$muse",
      "receiver": {
        "type": "webhook",
        "url": "http://muse-link:8788/v1/messages",
        "tokenFile": "/run/bridge/muse-link-token",
        "idempotent": true
      }
    }
  ],
  "callbackDestinations": {
    "https://hermes-tls": ["172.28.5.11"],
    "http://muse-link:8788": ["172.28.5.12"]
  }
}
JSON
echo "Wrote dev/.state and dev/.env. Fill in BEEPER_TOKEN and a model provider key in dev/.env."
