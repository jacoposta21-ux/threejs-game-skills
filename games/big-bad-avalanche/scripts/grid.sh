#!/bin/bash
# Parallel balance grid. Each line on stdin: G B H2 H3 DM FM (multipliers)
O=$(mktemp -d); i=0
while read -r a b c d g x; do i=$((i+1)); ( G=$a B=$b H2=$c H3=$d DM=$g FM=$x node scripts/balance.ts ${SKILL:-0.6} ${CAREERS:-3} ${MINUTES:-90} > "$O/$(printf %02d $i)" 2>&1; sed -i "1i ## G $a B $b H2 $c H3 $d DM $g FM $x" "$O/$(printf %02d $i)" ) & done; wait
for f in "$O"/*; do sed -n "${LINES_SHOWN:-1,4p;8p;12p}" "$f"; tail -4 "$f"; done; rm -r "$O"
