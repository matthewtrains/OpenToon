#!/usr/bin/env bash
# build.sh <S> <out dir> [gs source dir]: builds the GS replay tool from the current GS sources
S="$1"; O="$2"; cd "$(dirname "$0")/../.." || exit 1; W="$(cygpath -m "$PWD")"; V="${3:-$W/PS2Recomp/ps2xRuntime/src/lib/gs}"; mkdir -p "$O"; export MSYS_NO_PATHCONV=1
F="/nologo /EHsc /O2 /Ob2 /DNDEBUG /MD /Oi /Gy /fp:precise /arch:AVX2 /GS- /std:c++20 /Z7 /DPS2X_ENABLE_IOP_RPC_TRACE=1 /DPS2X_HAS_FFMPEG=1 /DPS2_RUNTIME_LOGS=1 -w"
I="-I\"$W/PS2Recomp/ps2xRuntime/include\" -I\"$W/PS2Recomp/ps2xRuntime/src/lib/Kernel\" -I\"$W/PS2Recomp/ps2xIOP/include\" -I$S/build/_deps/raylib-src/src"
G="$S/game"; FF="$G/ThirdParty/ffmpeg-prefix/src/ffmpeg_external/bin"
printf '%s\n' "$F $I" "\"$W/tools/gsreplay/replay.cpp\" \"$V/gs_cpu_backend.cpp\" \"$V/ps2_gs_memory.cpp\"" "/Fo$O/ /Fe$O/gsreplay.exe" "/link /DEBUG /FORCE:MULTIPLE $G/ps2xRuntime/ps2_runtime.lib $G/ps2xRuntime/rlImGui.lib $G/ps2xRuntime/imgui.lib $G/ps2xIOP/ps2_iop.lib $G/_deps/raylib-build/raylib/raylib.lib $FF/avcodec.lib $FF/avformat.lib $FF/avutil.lib $FF/swresample.lib $FF/swscale.lib bcrypt.lib secur32.lib ws2_32.lib user32.lib advapi32.lib ole32.lib shell32.lib opengl32.lib winmm.lib gdi32.lib kernel32.lib" > "$O/args.rsp"
cmd.exe /c "tools\\vs.cmd clang-cl @$O/args.rsp" > "$O/build.log" 2>&1 && echo "built $O/gsreplay.exe" || { grep -i "error" "$O/build.log" | head -20; exit 1; }
