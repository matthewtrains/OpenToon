@echo off
rem Runs a command inside the VS2022 x64 environment (cmake + ninja + cl on PATH)
call "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" >nul
%*
