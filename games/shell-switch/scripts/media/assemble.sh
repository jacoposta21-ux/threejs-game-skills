#!/bin/bash
# assemble.sh <trailer_dir> <land|port> <out.mp4>: game frames + end card + soundtrack -> 30 s H.264.
set -e
D=$1; M=$2; O=$3
SRC=$([ "$M" = land ] && echo landscape || echo portrait)
mkdir -p "$D/seq_$M"; rm -f "$D/seq_$M"/*
i=0
for f in "$D/$M"/f*.jpg "$D/end_$M"/e*.jpg; do ln -s "$f" "$D/seq_$M/$(printf 's%04d.jpg' $i)"; i=$((i+1)); done
echo "$M frames: $i"
ffmpeg -v error -y -framerate 30 -i "$D/seq_$M/s%04d.jpg" -i "$D/audio.webm" \
  -filter_complex "[0:v]fade=t=in:st=0:d=0.4,format=yuv420p[v];[1:a]atrim=0:30,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.3,afade=t=out:st=28.8:d=1.2[a]" \
  -map "[v]" -map "[a]" -t 30 -c:v libx264 -preset slow -crf 18 -profile:v high -pix_fmt yuv420p -r 30 -c:a aac -b:a 192k -movflags +faststart "$O"
ffprobe -v error -show_entries format=duration,size -show_entries stream=width,height,codec_name "$O"
