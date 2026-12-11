#!/usr/bin/env bash
# Serves the production build on 127.0.0.1:5180; `tailscale serve --https=5180` puts it on the tailnet.
set -euo pipefail
cd "$(dirname "$0")"
export HOST=127.0.0.1 PORT=5180
# The origin the browser sees: this machine's tailnet name, unless ORIGIN is set.
if [[ -z "${ORIGIN:-}" ]]; then
	host=$(tailscale status --json | python3 -c 'import json, sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')
	export ORIGIN="https://$host:5180"
fi
export BODY_SIZE_LIMIT=Infinity
export TAPE_JSON="$(cd .. && pwd)/tape-json/target/release/tape-json"
exec node build
