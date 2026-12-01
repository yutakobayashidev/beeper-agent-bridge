#!/usr/bin/env bash
# Verify the dev Beeper Server from another signed-in Beeper app (emoji comparison), without a GUI here.
# Needed to read encrypted history; new messages arrive without it. Never resets the recovery key.
set -euo pipefail
cd "$(dirname "$0")"
compose=(docker compose -f compose.yaml)
token=$(sed -n 's/^BEEPER_TOKEN=//p' .env)
[[ -n "$token" ]] || { echo "Run dev/beeper-login.sh first." >&2; exit 1; }
# The token goes through curl's stdin config, so it never appears in a process argument list.
api() {
  local method=$1 path=$2 body=${3:-}
  printf 'header = "Authorization: Bearer %s"\nheader = "Content-Type: application/json"\n' "$token" |
    "${compose[@]}" exec -T beeper curl -fsS --config - -X "$method" "http://127.0.0.1:23373$path" ${body:+-d "$body"}
}
field() { python3 -c 'import json,sys; v=json.load(sys.stdin)["verification"]; print(eval(sys.argv[1], {}, {"v": v}))' "$1"; }

id=$(api POST /v1/app/setup/verifications '{"purpose":"login"}' | field 'v["id"]')
echo "Open Beeper on your phone or another signed-in device and accept the verification request."
# The other device may start the emoji comparison itself; only start it when it has not.
until next=$(api GET "/v1/app/setup/verifications/$id" | field '"start" if "sas.start" in v.get("availableActions", []) else v["state"] if v["state"] in ("sas_ready", "cancelled", "error") else ""') && [[ -n "$next" ]]; do sleep 3; done
[[ "$next" == start ]] && api POST "/v1/app/setup/verifications/$id/sas/start" >/dev/null
[[ "$next" =~ ^(cancelled|error)$ ]] && { echo "Verification $next." >&2; exit 1; }
until emojis=$(api GET "/v1/app/setup/verifications/$id" | field 'v.get("sas", {}).get("emojis", "")') && [[ -n "$emojis" ]]; do sleep 2; done
echo "Emojis: $emojis"
read -rp "Do they match the other device? Confirm there, then type yes here: " answer
if [[ "$answer" != "yes" ]]; then
  api POST "/v1/app/setup/verifications/$id/cancel" '{"code":"m.mismatched_sas","reason":"Emoji mismatch"}' >/dev/null
  echo "Cancelled." >&2; exit 1
fi
api POST "/v1/app/setup/verifications/$id/sas/confirm" >/dev/null
until state=$(api GET "/v1/app/setup/verifications/$id" | field 'v["state"]') && [[ "$state" =~ ^(done|cancelled|error)$ ]]; do sleep 2; done
echo "Verification: $state"
