#!/usr/bin/env bash
# build-compare.sh <S> <vu1_programs.cpp> <out dir>: builds compare.exe against the game build's runtime library
S="$1"; V="PS2Recomp/ps2xRuntime/src/lib/vu"; P="$2"; O="$3"; cd "$(dirname "$0")/../.." || exit 1; mkdir -p "$O"; export MSYS_NO_PATHCONV=1; W="$(cygpath -m "$PWD")"
F="/nologo /EHsc /O2 /Ob2 /DNDEBUG /MD /Oi /Gy /fp:precise /arch:AVX2 /GS- /std:c++20 /DPS2X_ENABLE_IOP_RPC_TRACE=1 /DPS2X_HAS_FFMPEG=1 /DPS2_RUNTIME_LOGS=1 -w"
I="${4:+-I\"$4\"} -I\"$W/PS2Recomp/ps2xRuntime/include\" -I\"$W/PS2Recomp/ps2xRuntime/src/lib/Kernel\" -I\"$W/PS2Recomp/ps2xIOP/include\" -I$S/build/_deps/raylib-src/src"
G="$S/game"; FF="$G/ThirdParty/ffmpeg-prefix/src/ffmpeg_external/bin"
printf '%s\n' "$F $I" "\"$W/tools/vureplay/compare.cpp\" \"$P\" \"$W/$V/ps2_vu1_core.cpp\" \"$W/$V/ps2_vu1_lower.cpp\" \"$W/$V/ps2_vu1_upper.cpp\" \"$W/$V/ps2_vu1_native.cpp\"" "/Fo$O/ /Fe$O/compare.exe" "/link /FORCE:MULTIPLE $G/ps2xRuntime/ps2_runtime.lib $G/ps2xRuntime/rlImGui.lib $G/ps2xRuntime/imgui.lib $G/ps2xIOP/ps2_iop.lib $G/_deps/raylib-build/raylib/raylib.lib $FF/avcodec.lib $FF/avformat.lib $FF/avutil.lib $FF/swresample.lib $FF/swscale.lib bcrypt.lib secur32.lib ws2_32.lib user32.lib advapi32.lib ole32.lib shell32.lib opengl32.lib winmm.lib gdi32.lib kernel32.lib" > "$O/args.rsp"
cmd.exe /c "tools\\vs.cmd clang-cl @$O/args.rsp" > "$O/build.log" 2>&1 && echo "built $O/compare.exe" || { grep -i "error" "$O/build.log" | head -20; exit 1; }
