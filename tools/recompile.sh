#!/usr/bin/env bash
# recompile.sh <tools build dir> <generated source dir>: ELF -> function map -> config -> C++
set -e; cd "$(dirname "$0")/.."; T="$1"; G="$2"; mkdir -p "$G"
node tools/funcmap.js game/SLUS_218.18 game/functions.csv
node tools/genconfig.js game/SLUS_218.18 game/functions.csv games/globs-of-doom/analyzer.toml "$G" game/config.toml games/globs-of-doom/stubs.txt
"$T/ps2xRecomp/ps2_recomp.exe" game/config.toml > "$G.log" 2>&1 || { tail -20 "$G.log"; exit 1; }
node tools/vu/vurecomp.js game/SLUS_218.18 games/globs-of-doom/vu1.txt "$G/vu1_programs.cpp" | tail -1
# remove sources of functions that are no longer in the map
node -e 'const fs=require("fs"),g=process.argv[1];const h=fs.readFileSync(g+"/ps2_recompiled_functions.h","utf8")+fs.readFileSync(g+"/register_functions.cpp","utf8");let n=0;for(const f of fs.readdirSync(g))if(/^sub_.*\.cpp$/.test(f)&&!h.includes(f.slice(0,-4))){fs.unlinkSync(g+"/"+f);n++}console.log("stale files removed:",n)' "$G"
grep -E "Functions processed|Unhandled|promotions|completed" "$G.log"
