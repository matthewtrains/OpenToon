@rem configure-shaders.cmd <build dir> <Granite source>: the shader compiler, slangmosh, for changes to parallel-gs/gs/shaders
cmake -G Ninja -S %2 -B %1 -DCMAKE_BUILD_TYPE=Release -DGRANITE_RENDERER=OFF -DGRANITE_PLATFORM=null -DGRANITE_VULKAN_FOSSILIZE=OFF -DGRANITE_RENDERDOC_CAPTURE=OFF -DGRANITE_VULKAN_DXGI_INTEROP=OFF -DGRANITE_INSTALL_TARGETS=OFF
