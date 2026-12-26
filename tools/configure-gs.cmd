@echo off
rem %1 = build directory: the GPU renderer (parallel-gs) as libraries
set LLVM=C:/Program Files/Microsoft Visual Studio/2022/Community/VC/Tools/Llvm/x64/bin
cmake -S "%~dp0..\parallel-gs" -B "%~1" -G Ninja -DCMAKE_BUILD_TYPE=Release -DPARALLEL_GS_STANDALONE=ON -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL -DCMAKE_C_COMPILER=cl -DCMAKE_CXX_COMPILER=cl
