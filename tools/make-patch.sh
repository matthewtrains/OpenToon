#!/usr/bin/env bash
# make-patch.sh: writes the changes made in PS2Recomp/ and parallel-gs/ to patches/, without touching their indexes
cd "$(dirname "$0")/.."
for pair in PS2Recomp:ps2recomp parallel-gs:parallel-gs; do
  R="${pair%%:*}" P="patches/${pair##*:}.patch" I="$(mktemp)"; cp "$R/.git/index" "$I"
  GIT_INDEX_FILE="$I" git -C "$R" add -A 2>/dev/null; GIT_INDEX_FILE="$I" git -C "$R" diff --cached --binary HEAD > "$P"; rm -f "$I"; echo "$P: $(grep -c '^diff ' "$P") files"
done
