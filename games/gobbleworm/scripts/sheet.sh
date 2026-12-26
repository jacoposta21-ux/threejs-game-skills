#!/bin/bash
# scripts/sheet.sh out.png WxH mobile lang state...  -> captures states 3 at a time and tiles them
out=$1 size=$2 mob=$3 lang=$4; shift 4; mkdir -p artifacts/s; i=0; in=()
for s in "$@"; do node scripts/shot.mjs $s artifacts/s/$s-$size.png $size "$mob" $lang | grep -E "PAGEERROR|^error" & in+=(-i artifacts/s/$s-$size.png); i=$((i+1)); [ $((i%3)) = 0 ] && wait; done; wait
ffmpeg -v error -y "${in[@]}" -filter_complex "$(for ((k=0;k<i;k++)); do echo -n "[$k]"; done)xstack=inputs=$i:grid=${GRID:-2x2}" $out
