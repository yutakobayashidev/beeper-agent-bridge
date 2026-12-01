#!/usr/bin/env bash
# Sign the dev Beeper Server in with an email code and store its access token in dev/.env.
# The token is never printed. It is the server's session token, the same credential the
# production setup uses as the Desktop API and MCP bearer.
set -euo pipefail
cd "$(dirname "$0")"
compose=(docker compose -f compose.yaml)
api() { "${compose[@]}" exec -T beeper curl -fsS -X POST "http://127.0.0.1:23373$1" -H 'Content-Type: application/json' -d @-; }

[[ -f .env ]] || { echo "Run dev/setup.sh first." >&2; exit 1; }
read -rp 'Beeper email: ' email
sid=$(printf '{}' | api /v1/app/setup/start | python3 -c 'import json,sys; print(json.load(sys.stdin)["setupRequestID"])')
python3 -c 'import json,sys; print(json.dumps({"setupRequestID": sys.argv[1], "email": sys.argv[2]}))' "$sid" "$email" |
  api /v1/app/setup/email >/dev/null
read -rsp 'Emailed code: ' code; echo
python3 -c 'import json,sys; print(json.dumps({"setupRequestID": sys.argv[1], "response": sys.argv[2]}))' "$sid" "$code" |
  api /v1/app/setup/response >/dev/null

token=$("${compose[@]}" exec -T beeper sqlite3 -readonly /data/account.db 'SELECT access_token FROM account LIMIT 1')
[[ "$token" =~ ^[A-Za-z0-9._~+/=-]+$ ]] || { echo "No access token found after sign-in." >&2; exit 1; }
umask 077
python3 - "$token" <<'PY'
import pathlib, re, sys
env = pathlib.Path(".env")
text = env.read_text()
text = re.sub(r"(?m)^BEEPER_TOKEN=.*$", "BEEPER_TOKEN=" + sys.argv[1], text) if re.search(r"(?m)^BEEPER_TOKEN=", text) else text + "BEEPER_TOKEN=" + sys.argv[1] + "\n"
env.write_text(text)
PY
echo "Signed in. Stored BEEPER_TOKEN in dev/.env."
echo "Approve this new device from another signed-in Beeper app to read encrypted history."
