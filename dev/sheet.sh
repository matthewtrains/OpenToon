#!/usr/bin/env bash
# sheet.sh <scratch dir> <out.png> <run dir> <second>...: 3-column contact sheet of captured frames
S="$1"; OUT="$2"; R="$3"; shift 3; D=$(mktemp -d "$S/sheet.XXXXXX"); n=0
for s in "$@"; do f="$R/frame_$(printf %04d "$s").png"; [ -f "$f" ] && "$S/build/ThirdParty/ffmpeg-prefix/src/ffmpeg_external/bin/ffmpeg.exe" -loglevel error -y -i "$f" -vf "scale=640:448:force_original_aspect_ratio=decrease,pad=640:448:(ow-iw)/2:(oh-ih)/2:gray" "$D/$(printf %02d $n).png" && n=$((n+1)); done
"$S/build/ThirdParty/ffmpeg-prefix/src/ffmpeg_external/bin/ffmpeg.exe" -loglevel error -y -framerate 1 -i "$D/%02d.png" -vf "tile=3x$(((n+2)/3))" -frames:v 1 "$OUT"; echo "$n frames -> $OUT"
