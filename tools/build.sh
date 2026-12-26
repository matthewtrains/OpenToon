#!/usr/bin/env bash
# build.sh <build dir> [ninja targets...]  - configure (if needed) and build; exits non-zero on real failure
set -o pipefail; export MSYS_NO_PATHCONV=1
B="$1"; shift; cd "$(dirname "$0")/.." || exit 1
if [ ! -f "$B/build.ninja" ] || [ -n "$RECONFIGURE" ]; then
  cmd.exe /c "tools\\vs.cmd tools\\$([ "$RECONFIGURE" = game ] && echo configure-game || { [ "$RECONFIGURE" = launcher ] && echo configure-launcher || echo configure; }).cmd $B $GAME_ARGS" > "$B.configure.log" 2>&1 || { echo CONFIGURE FAILED; grep -A8 "CMake Error" "$B.configure.log"; exit 1; }
fi
cmd.exe /c "tools\\vs.cmd cmake --build $B ${*:+--target $*} ${KEEP:+-- -k 0}" > "$B.build.log" 2>&1; rc=$?
[ $rc = 0 ] && echo "BUILD OK ($*)" || { echo "BUILD FAILED rc=$rc"; grep -E "error [A-Z]+[0-9]+| error: |FAILED|fatal|CMake Error" "$B.build.log" | sort -u | head -30; }
exit $rc
