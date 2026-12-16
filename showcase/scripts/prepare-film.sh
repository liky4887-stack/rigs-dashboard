#!/usr/bin/env bash
# Local-only media preparation. Do not commit the inputs or outputs.
set -euo pipefail
if [[ $# -ne 1 ]]; then printf 'Usage: %s /path/to/approved-source.mp4\n' "$0" >&2; exit 2; fi
source_file=$(realpath -- "$1")
cd -- "$(dirname -- "$0")/.."
mkdir -p public/media
ffmpeg -v error -i "$source_file" -map 0:v:0 -an -c:v libx264 -preset fast -crf 22 -g 6 -keyint_min 6 -sc_threshold 0 -pix_fmt yuv420p -movflags +faststart -y public/media/rig-assembly.mp4
ffmpeg -v error -i "$source_file" -map 0:a:0 -vn -c:a copy -movflags +faststart -y public/media/rig-assembly-audio.m4a
ffmpeg -v error -ss 0.1 -i "$source_file" -frames:v 1 -vf 'format=yuvj420p' -y public/media/rig-assembly-poster.jpg
ffmpeg -v error -ss 7.6 -i "$source_file" -frames:v 1 -vf 'format=yuvj420p' -y public/media/rig-complete.jpg
ffmpeg -v error -i public/media/rig-complete.jpg -frames:v 1 -vf 'scale=72:128,gblur=sigma=6,scale=720:1280,format=yuvj420p' -y public/media/rig-ambient.jpg
