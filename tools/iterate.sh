#!/usr/bin/env bash
# iterate.sh <scratch dir> [seconds]: regenerate, rebuild what changed, run, show the interesting log lines
S="$1"; cd "$(dirname "$0")/.."
[ -n "$NOGEN" ] || bash tools/recompile.sh "$S/build" "$S/gen" | tail -4 || exit 1
( time KEEP=1 bash tools/build.sh "$S/game" ps2EntryRunner ) 2>&1 | grep -v "^$\|user\|sys" | cut -c1-300
[ "${PIPESTATUS[0]}" = 0 ] || exit 1
bash tools/run.sh "$S/game" "${2:-20}" "${3:-5}"
grep -a -v "^INFO\|^\[perf" "$S/game/run/log.txt" | cut -c1-500 | awk '{k=$0; gsub(/[0-9a-fA-Fx]{3,}/,"#",k); if(++n[k]<=4) print}' | head -${LINES_MAX:-90}
