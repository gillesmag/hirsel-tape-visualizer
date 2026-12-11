#!/usr/bin/env bash
# Decode every tape in fixtures/ to app/static/fixtures/<name>.json and write the index.
# A tape with fixtures/<name>.sites (written by HIRSEL_TAPE_SITES while recording) gets
# each provider call's source position and the source files those positions name: the
# program's from fixtures-src/<name>/, the toolchain's from fixtures-src/<name>/toolchain/std
# when the fixture snapshots it, else $HIRSEL_DIR/core.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
hirsel=${HIRSEL_DIR:-$(cd "$here/../hirsel" && pwd)}
bin="$here/tape-json/target/release/tape-json"
(cd "$here/tape-json" && cargo build --release -q 2>/dev/null)
out="$here/app/static/fixtures"
mkdir -p "$out"
names=()
for tape in "$here"/fixtures/*.tape; do
	name=$(basename "$tape" .tape)
	extra=()
	if [[ -f "$here/fixtures/$name.sites" ]]; then
		# A fixture recorded by an older compiler keeps the std files it was built with.
		std="$hirsel/core/std/"
		[[ -d "$here/fixtures-src/$name/toolchain/std" ]] && std="$here/fixtures-src/$name/toolchain/std/"
		extra=(--sites "$here/fixtures/$name.sites"
			--root "local/app@1/=$here/fixtures-src/$name/"
			--root "@toolchain/std@1/=$std"
			--root "@toolchain/core@1/=$hirsel/core/core/")
	fi
	"$bin" "$tape" "${extra[@]}" >"$out/$name.json"
	names+=("\"$name\"")
done
(IFS=,; echo "[${names[*]}]") >"$out/index.json"
echo "wrote ${#names[@]} fixtures to $out"
