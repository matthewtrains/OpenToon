#!/usr/bin/env bash
# level.sh <S> <seconds>: test run that skips the movies and starts a new game; the first level is up after about 35 s
export PS2X_SKIP_MOVIES="${PS2X_SKIP_MOVIES:-1}" PS2X_MUTE="${PS2X_MUTE:-9}" PS2X_PAD_SCRIPT="${PAD:-12:START,15:CROSS,18:CROSS,21:UP,23:CROSS,27:CROSS,31:CROSS,35:CROSS,39:CROSS}"
bash "$(dirname "$0")/run.sh" "$1/game" "${2:-50}" "${3:-1}"; grep -a "^\[title" "$1/game/run/log.txt" | sed 's/.*Doom - //' | tr '\n' ' '; echo
grep -a -i "missing\|unhandled\|reserved\|unimplemented\|exception\|\[VU1\]" "$1/game/run/log.txt" | sort | uniq -c | sort -rn | cut -c1-200 | head -8
