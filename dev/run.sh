#!/usr/bin/env bash
# run.sh <build dir> <seconds> [capture every n s]: scripted run of Globs of Doom, or of ELF=<executable> ISO=<disc>; log and frames go to <build dir>/run
B="$1"; R="$B/run"; mkdir -p "$R"; rm -f "$R"/frame_*.png "$R/log.txt"; cd "$(dirname "$0")/.."
export PS2X_CAPTURE_DIR="$R" PS2X_CAPTURE_EVERY="${3:-5}" PS2X_RUN_SECONDS="$2" PS2X_PERF_LOG=1 PS2X_THREAD_DUMP=1 PS2X_RAM_DUMP="$R/ram.bin" PS2X_TRACE_FILES=1 PS2X_VRAM_DUMP="$R/vram.bin" PS2X_TRACE_GS="${PS2X_TRACE_GS:-0}"
[ -d "$R/mc0" ] || { [ -n "$ELF" ] && mkdir "$R/mc0" || cp -r game/mc0 "$R/mc0"; }; export PS2X_MEMORY_CARD="$(cygpath -m "$R/mc0")"
export PS2X_MUTE="${PS2X_MUTE:-34}" PS2X_SETTINGS="$(cygpath -m "${PS2X_SETTINGS:-dev/test-settings.ini}")"
timeout $(($2 + 20)) "$B/ps2xRuntime/ps2EntryRunner.exe" "${ELF:-game/SLUS_218.18}" --iso "$(cygpath -w "$PWD/${ISO:-spongebob squarepants nicktoons globs of doom PS2.iso}")" > "$R/log.txt" 2>&1
echo "rc=$? lines=$(wc -l < "$R/log.txt") frames: $(ls "$R" | grep -c png)"
