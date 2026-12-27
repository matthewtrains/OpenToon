#!/usr/bin/env bash
# scene-shaders.sh: compiles the shaders of the Enhanced passes (parallel-gs/gs/shaders/scene*) to scene.hpp, with slangmosh from
# <work folder>/shader-tools, which dev/configure-shaders.cmd sets up. The other shaders come compiled with parallel-gs.
cd "$(dirname "$0")/../parallel-gs/gs/shaders" && "${SLANGMOSH:-$HOME/OpenToon/shader-tools/build/slangmosh.exe}" --output scene.hpp --output-interface scene_iface.hpp -O --strip --namespace ParallelGSScene scene.json

# With "all": those of parallel-gs too, after a change to one of them.
[ "$1" = all ] && "${SLANGMOSH:-$HOME/OpenToon/shader-tools/build/slangmosh.exe}" --output slangmosh.hpp --output-interface slangmosh_iface.hpp -O --strip --namespace ParallelGS slangmosh.json
