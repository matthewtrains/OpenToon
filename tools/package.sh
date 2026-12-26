#!/usr/bin/env bash
# package.sh <game build dir>: copies the finished game to play/, where "Play Globs of Doom.cmd" starts it
cd "$(dirname "$0")/.."; mkdir -p play
cp "$1"/ps2xRuntime/ps2EntryRunner.exe play/ && cp -u "$1"/ps2xRuntime/*.dll play/ 2>/dev/null
cp -u "$1"/ThirdParty/ffmpeg-prefix/src/ffmpeg_external/bin/{avcodec,avformat,avutil,swresample,swscale}*.dll play/
printf '@echo off\r\ncd /d "%%~dp0.."\r\nstart "" /min cmd /c ""play\\ps2EntryRunner.exe" game\\SLUS_218.18 --iso "spongebob squarepants nicktoons globs of doom PS2.iso" > play\\log.txt 2>&1"\r\n' > "play/Play Globs of Doom.cmd"
du -sh play
