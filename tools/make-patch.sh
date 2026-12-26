#!/usr/bin/env bash
# make-patch.sh: writes the changes made in PS2Recomp/ to patches/ps2recomp.patch, without touching its index
cd "$(dirname "$0")/.."; I="$(mktemp)"; cp PS2Recomp/.git/index "$I"; export GIT_INDEX_FILE="$I"
git -C PS2Recomp add -A 2>/dev/null; git -C PS2Recomp diff --cached --binary HEAD > patches/ps2recomp.patch; rm -f "$I"
grep -c '^diff ' patches/ps2recomp.patch
