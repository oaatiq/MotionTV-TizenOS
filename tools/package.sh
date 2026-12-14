#!/usr/bin/env bash
# Builds MotionTV Probe and packages it as a signed .wgt with the Tizen CLI (from Tizen Studio).
#
#   tools/package.sh                 access variant "all":  <access origin="*" subdomains="true"/>
#   tools/package.sh none            no <access> element at all
#   tools/package.sh http://192.168.1.20:8765
#                                    only that origin (the lab), to see whether the TV enforces it
#
# The variant is written into the package (js/build-info.js) and so into every record the app
# makes: the CORS experiment compares the same tests across variants (docs/TEST-PROTOCOL.md).
#
# Environment:
#   TIZEN_CLI       the tizen command (default: tizen, or tizen.bat on Windows' Git Bash)
#   TIZEN_PROFILE   the security profile made in Tizen Studio's Certificate Manager, with a
#                   Samsung certificate whose distributor certificate lists the TVs' DUIDs
#                   (default: MotionTV)
#
# app/config.local.json, if present, is packaged too: it pre-fills Setup on a first start and holds
# your provider's credentials. Such a .wgt is for your own TVs only; do not share or commit it.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VARIANT="${1:-all}"
PROFILE="${TIZEN_PROFILE:-MotionTV}"
STAGE="$ROOT/dist/wgt-src"

case "$VARIANT" in
  all)  ACCESS='<access origin="*" subdomains="true"/>' ; LABEL='all' ;;
  none) ACCESS='' ; LABEL='none' ;;
  http://*|https://*)
    ORIGIN="$(printf '%s' "$VARIANT" | sed -E 's#^(https?://[^/]+).*#\1#')"
    ACCESS="<access origin=\"$ORIGIN\" subdomains=\"false\"/>"
    LABEL="origin $ORIGIN" ;;
  *) echo "Unknown variant '$VARIANT': use all, none, or an origin such as http://192.168.1.20:8765" >&2; exit 2 ;;
esac

echo "Building…"
(cd "$ROOT" && npm run --silent build)

rm -rf "$STAGE"
mkdir -p "$STAGE/js" "$STAGE/css"

# config.xml with the chosen <access> between the markers.
node - "$ROOT/app/config.xml" "$STAGE/config.xml" "$ACCESS" <<'EOF'
var fs = require('fs');
var source = fs.readFileSync(process.argv[2], 'utf8');
var marked = /<!--ACCESS-->[\s\S]*?<!--\/ACCESS-->/;
if (!marked.test(source)) { console.error('config.xml has no <!--ACCESS--> markers'); process.exit(1); }
fs.writeFileSync(process.argv[3], source.replace(marked, '<!--ACCESS-->' + (process.argv[4] ? '\n    ' + process.argv[4] + '\n    ' : '') + '<!--/ACCESS-->'));
EOF

cp "$ROOT/app/index.html" "$ROOT/app/icon.png" "$STAGE/"
cp "$ROOT/app/css/app.css" "$STAGE/css/"
cp "$ROOT/app/js/app.js" "$STAGE/js/"

COMMIT="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
if [ -n "$(git -C "$ROOT" status --porcelain 2>/dev/null)" ]; then COMMIT="$COMMIT-modified"; fi
BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
printf "window.MOTIONTV_BUILD = { access: '%s', builtAt: '%s', commit: '%s' };\n" "$LABEL" "$BUILT_AT" "$COMMIT" > "$STAGE/js/build-info.js"

if [ -f "$ROOT/app/config.local.json" ]; then
  cp "$ROOT/app/config.local.json" "$STAGE/"
  echo "Included app/config.local.json (credentials): keep this .wgt to your own TVs."
fi

CLI="${TIZEN_CLI:-}"
if [ -z "$CLI" ]; then
  if command -v tizen >/dev/null 2>&1; then CLI=tizen
  elif command -v tizen.bat >/dev/null 2>&1; then CLI=tizen.bat
  fi
fi
if [ -z "$CLI" ]; then
  echo
  echo "Staged in $STAGE (access: $LABEL), but the Tizen CLI was not found."
  echo "Install Tizen Studio with the TV extensions, put tizen-studio/tools/ide/bin on PATH"
  echo "(or set TIZEN_CLI), then run this again. README.md, 'Install on a TV', has the steps."
  exit 1
fi

echo "Signing with the security profile '$PROFILE'…"
"$CLI" package -t wgt -s "$PROFILE" -- "$STAGE"

WGT="$(ls -t "$STAGE"/*.wgt 2>/dev/null | head -n 1 || true)"
if [ -z "$WGT" ]; then echo "tizen package made no .wgt (see its output above)." >&2; exit 1; fi
NAME="MotionTVProbe-$(printf '%s' "$VARIANT" | sed -E 's#^https?://##; s#[^A-Za-z0-9._-]+#_#g').wgt"
mv "$WGT" "$ROOT/dist/$NAME"
echo
echo "Packaged: dist/$NAME (access: $LABEL, commit $COMMIT)"
echo "Install:  $CLI install -n dist/$NAME -t <device name from 'sdb devices'>"
