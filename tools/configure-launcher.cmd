@echo off
rem %1 = build directory, %2 = folder with the libraries
cmake -S "%~dp0..\launcher" -B "%~1" -G Ninja -DCMAKE_BUILD_TYPE=Release -Wno-dev -DFETCHCONTENT_SOURCE_DIR_RAYLIB=%~2/raylib -DFETCHCONTENT_SOURCE_DIR_IMGUI=%~2/imgui -DFETCHCONTENT_SOURCE_DIR_RLIMGUI=%~2/rlimgui
