#!/bin/bash
# Builds the two uploads: basic (no ads, for Basic Launch) and full (ads on, for Full Launch).
set -e
cd "$(dirname "$0")/.."
npm run -s build; npm run -s build:full
mkdir -p release; rm -f release/*.zip
(cd dist && zip -qr ../release/gobbleworm-basic.zip .); (cd dist-full && zip -qr ../release/gobbleworm-full.zip .)
ls -l release/*.zip; du -sh dist
