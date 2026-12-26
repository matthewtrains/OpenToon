cmake_minimum_required(VERSION 3.21)
project(Launcher C CXX RC)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_MSVC_RUNTIME_LIBRARY MultiThreaded)

include(FetchContent)
set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(BUILD_GAMES OFF CACHE BOOL "" FORCE)
FetchContent_Declare(raylib GIT_REPOSITORY https://github.com/raysan5/raylib.git GIT_TAG 5.5 GIT_SHALLOW TRUE)
FetchContent_Declare(imgui GIT_REPOSITORY https://github.com/ocornut/imgui.git GIT_TAG v1.92.7-docking GIT_SHALLOW TRUE)
FetchContent_Declare(rlimgui GIT_REPOSITORY https://github.com/raylib-extras/rlImGui.git GIT_TAG Raylib_5_5 GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(raylib imgui rlimgui)

set(runtime ${CMAKE_CURRENT_SOURCE_DIR}/../PS2Recomp/ps2xRuntime)
add_executable(OpenToon WIN32 main.cpp platform.cpp OpenToon.rc ${runtime}/src/lib/host_settings.cpp
    ${imgui_SOURCE_DIR}/imgui.cpp ${imgui_SOURCE_DIR}/imgui_draw.cpp ${imgui_SOURCE_DIR}/imgui_tables.cpp ${imgui_SOURCE_DIR}/imgui_widgets.cpp
    ${rlimgui_SOURCE_DIR}/rlImGui.cpp)
target_include_directories(OpenToon PRIVATE ${runtime}/include ${imgui_SOURCE_DIR} ${rlimgui_SOURCE_DIR})
target_link_libraries(OpenToon PRIVATE raylib comdlg32 shell32)
if(MSVC)
    target_compile_options(OpenToon PRIVATE /utf-8 /EHsc)
    target_link_options(OpenToon PRIVATE /ENTRY:mainCRTStartup)
endif()
