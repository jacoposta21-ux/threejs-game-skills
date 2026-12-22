#!/usr/bin/env bash
# Builds the two deliverables:
#   release/perfect-hue-crazygames-html5.zip  — the game only (dist/), ready to upload
#   release/perfect-hue-source.zip            — the complete project source (no node_modules/dist),
#                                               with the text test reports under reports/
#   release/perfect-hue-test-report.zip       — test reports + screenshots of the last run
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist release && mkdir -p release
npm run build >/dev/null
# The HTML5 build must not contain test hooks, source maps or development files.
if grep -rl "__THREE_GAME_TEST_HOOKS__" dist >/dev/null; then echo "test hooks found in dist" >&2; exit 1; fi
if find dist -name "*.map" | grep -q .; then echo "source maps found in dist" >&2; exit 1; fi
(cd dist && zip -qr ../release/perfect-hue-crazygames-html5.zip .)
# Source: every tracked file plus the generated data the game needs.
git ls-files -z . | xargs -0 zip -q release/perfect-hue-source.zip
# Test reports (artifacts/ is not versioned): text files into the source zip, everything into a report zip.
REPORTS=$(cd artifacts && ls *.md *.json *.log *.txt 2>/dev/null || true)
if [ -n "$REPORTS" ]; then
  tmp=$(mktemp -d) && mkdir -p "$tmp/reports"
  for f in $REPORTS; do cp "artifacts/$f" "$tmp/reports/"; done
  (cd "$tmp" && zip -qr "$OLDPWD/release/perfect-hue-source.zip" reports)
  LATEST=$(ls -d artifacts/pass-* 2>/dev/null | sort -V | tail -1)
  [ -n "$LATEST" ] && cp -r "$LATEST" "$tmp/reports/"
  (cd "$tmp" && zip -qr "$OLDPWD/release/perfect-hue-test-report.zip" reports)
  rm -rf "$tmp"
fi
echo "HTML5 build:  $(du -h release/perfect-hue-crazygames-html5.zip | cut -f1)  ($(unzip -l release/perfect-hue-crazygames-html5.zip | tail -1 | awk '{print $2}') files)"
echo "Source:       $(du -h release/perfect-hue-source.zip | cut -f1)  ($(unzip -l release/perfect-hue-source.zip | tail -1 | awk '{print $2}') files)"
[ -f release/perfect-hue-test-report.zip ] && echo "Test report:  $(du -h release/perfect-hue-test-report.zip | cut -f1)  ($(unzip -l release/perfect-hue-test-report.zip | tail -1 | awk '{print $2}') files)"
