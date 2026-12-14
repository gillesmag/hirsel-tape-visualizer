#!/usr/bin/env bash
# Records examples/live-orders into live/ (the app's LIVE_DIR) so the debugger can follow it:
#
#   scripts/live-orders.sh [N] [PAUSE_US] [NAME]
#
# then pick live:NAME in the debugger's tape menu (or open /?live=NAME). The program is
# built once into bench/bin/live-orders with the hooked record runtime from bench/rt (see
# bench/), the build that writes HIRSEL_TAPE_SITES. Set CC_WRAPPER to a C compiler that links
# against the host's libc when the toolchain's own link kit is older than the runtime archive.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
hirsel=${HIRSEL_DIR:-$(cd "$here/../hirsel" && pwd)}
n=${1:-20000}
pause=${2:-3000}
name=${3:-live-orders}
bin="$here/bench/bin/live-orders"
live="$here/live"
mkdir -p "$live" "$here/bench/bin"
if [[ ! -x "$bin" || "$here/examples/live-orders/main.hirsel" -nt "$bin" ]]; then
	cc=()
	[[ -n "${CC_WRAPPER:-}" ]] && cc=(--cc "$CC_WRAPPER")
	(cd "$hirsel" && hirsel build "$here/examples/live-orders" --set build.recording=true --backend cranelift \
		"${cc[@]}" --runtime "$here/bench/rt/hooked.a" \
		--grant Tasks --grant Stdout --grant Stderr --grant Clock -o "$bin")
fi
rm -f "$live/$name.tape" "$live/$name.sites"
# Where the sites' files are: the program, and the std it was compiled with (the one
# fixtures-src/orders keeps a copy of).
cat >"$live/$name.roots" <<ROOTS
local/app@1/=$here/examples/live-orders/
@toolchain/std@1/=$here/fixtures-src/orders/toolchain/std/
@toolchain/core@1/=$hirsel/core/core/
ROOTS
echo "recording $live/$name.tape: $n orders, $pause µs each"
HIRSEL_RECORD="$live/$name.tape" HIRSEL_TAPE_SITES="$live/$name.sites" "$bin" "$n" "$pause" 2>/dev/null
