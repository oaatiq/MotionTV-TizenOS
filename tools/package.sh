#!/usr/bin/env bash
# Builds MotionTV and packages it as a signed .wgt with the Tizen CLI (from Tizen Studio).
#
# Two builds come from the same source (docs/parity, decision D-07):
#   MOTIONTV_FLAVOUR=viewer (default)   MotionTV as viewers get it: Android MotionTV's screens only
#   MOTIONTV_FLAVOUR=developer          "MotionTV Probe": the probe's test and measurement screens
#                                       first, and MotionTV's from its Watch TV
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
#   MOTIONTV_VERSION  the version written into config.xml, as x.y.z (default: config.xml's own)
#   MOTIONTV_RELEASE  1 for a package to share (the release workflow sets it): refuses to run
#                   when app/config.local.json exists, so no credentials can go into it
#   MOTIONTV_UNSIGNED 1 to create an unsigned .wgt archive for target-specific signing
#
# app/config.local.json, if present, is packaged too: it pre-fills Setup on a first start and holds
# your provider's credentials. Such a .wgt is for your own TVs only; do not share or commit it.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VARIANT="${1:-all}"
PROFILE="${TIZEN_PROFILE:-MotionTV}"
FLAVOUR="${MOTIONTV_FLAVOUR:-viewer}"
UNSIGNED="${MOTIONTV_UNSIGNED:-0}"
case "$UNSIGNED" in
  0|1) ;;
  *) echo "Unknown MOTIONTV_UNSIGNED '$UNSIGNED': use 0 or 1" >&2; exit 2 ;;
esac
case "$FLAVOUR" in
  viewer)    BUILD_SCRIPT=build ;     APP_NAME='MotionTV' ;       WGT_BASE='MotionTV' ;;
  developer) BUILD_SCRIPT=build:dev ; APP_NAME='MotionTV Probe' ; WGT_BASE='MotionTVProbe' ;;
  *) echo "Unknown MOTIONTV_FLAVOUR '$FLAVOUR': use viewer or developer" >&2; exit 2 ;;
esac
STAGE="$ROOT/dist/wgt-src"
VERSION="${MOTIONTV_VERSION:-}"
if [ -n "$VERSION" ]; then
  # Tizen's version: x.y.z, x and y 0–255, z 0–65535.
  if ! printf '%s' "$VERSION" | grep -Eq '^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,5}$' ||
     [ "$(echo "$VERSION" | cut -d. -f1)" -gt 255 ] || [ "$(echo "$VERSION" | cut -d. -f2)" -gt 255 ] ||
     [ "$(echo "$VERSION" | cut -d. -f3)" -gt 65535 ]; then
    echo "MOTIONTV_VERSION '$VERSION' is not a Tizen version (x.y.z, x and y up to 255, z up to 65535)" >&2; exit 2
  fi
fi
if [ "${MOTIONTV_RELEASE:-}" = 1 ] && [ -f "$ROOT/app/config.local.json" ]; then
  echo "app/config.local.json exists: a package to share must not contain credentials. Move it away first." >&2; exit 2
fi

case "$VARIANT" in
  all)  ACCESS='<access origin="*" subdomains="true"/>' ; LABEL='all' ;;
  none) ACCESS='' ; LABEL='none' ;;
  http://*|https://*)
    ORIGIN="$(printf '%s' "$VARIANT" | sed -E 's#^(https?://[^/]+).*#\1#')"
    ACCESS="<access origin=\"$ORIGIN\" subdomains=\"false\"/>"
    LABEL="origin $ORIGIN" ;;
  *) echo "Unknown variant '$VARIANT': use all, none, or an origin such as http://192.168.1.20:8765" >&2; exit 2 ;;
esac

echo "Building the $FLAVOUR build…"
(cd "$ROOT" && npm run --silent "$BUILD_SCRIPT")

rm -rf "$STAGE"
mkdir -p "$STAGE/js" "$STAGE/css"

# config.xml with the chosen <access> between the markers, and the build's name.
node - "$ROOT/app/config.xml" "$STAGE/config.xml" "$ACCESS" "$APP_NAME" "$VERSION" <<'EOF'
var fs = require('fs');
var source = fs.readFileSync(process.argv[2], 'utf8');
var marked = /<!--ACCESS-->[\s\S]*?<!--\/ACCESS-->/;
if (!marked.test(source)) { console.error('config.xml has no <!--ACCESS--> markers'); process.exit(1); }
var out = source.replace(marked, '<!--ACCESS-->' + (process.argv[4] ? '\n    ' + process.argv[4] + '\n    ' : '') + '<!--/ACCESS-->');
out = out.replace(/<name>[^<]*<\/name>/, '<name>' + process.argv[5] + '</name>');
if (process.argv[6]) {
  var widget = /(<widget\b[^>]*?\sversion=")[^"]*(")/;
  if (!widget.test(out)) { console.error('config.xml has no version on <widget>'); process.exit(1); }
  out = out.replace(widget, '$1' + process.argv[6] + '$2');
}
fs.writeFileSync(process.argv[3], out);
EOF

sed "s#<title>[^<]*</title>#<title>$APP_NAME</title>#" "$ROOT/app/index.html" > "$STAGE/index.html"
cp "$ROOT/app/icon.png" "$STAGE/"
cp "$ROOT/app/css/app.css" "$STAGE/css/"
cp "$ROOT/app/js/app.js" "$STAGE/js/"

COMMIT="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
if [ -n "$(git -C "$ROOT" status --porcelain 2>/dev/null)" ]; then COMMIT="$COMMIT-modified"; fi
BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
printf "window.MOTIONTV_BUILD = { access: '%s', builtAt: '%s', commit: '%s', flavour: '%s' };\n" "$LABEL" "$BUILT_AT" "$COMMIT" "$FLAVOUR" > "$STAGE/js/build-info.js"
echo "Version $(node -e 'var m = /<widget\b[^>]*?\sversion="([^"]*)"/.exec(require("fs").readFileSync(process.argv[1], "utf8")); console.log(m ? m[1] : "?")' "$STAGE/config.xml")"

if [ -f "$ROOT/app/config.local.json" ]; then
  cp "$ROOT/app/config.local.json" "$STAGE/"
  echo "Included app/config.local.json (credentials): keep this .wgt to your own TVs."
fi

NAME="$WGT_BASE-$(printf '%s' "$VARIANT" | sed -E 's#^https?://##; s#[^A-Za-z0-9._-]+#_#g').wgt"
if [ "$UNSIGNED" = 1 ]; then
  if ! command -v zip >/dev/null 2>&1; then
    echo "zip is required to create an unsigned .wgt archive." >&2
    exit 1
  fi
  rm -f "$ROOT/dist/$NAME"
  (cd "$STAGE" && zip -X -qr "$ROOT/dist/$NAME" .)
  echo
  echo "Packaged unsigned: dist/$NAME ($FLAVOUR build, access: $LABEL, commit $COMMIT)"
  exit 0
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
mv "$WGT" "$ROOT/dist/$NAME"
echo
echo "Packaged: dist/$NAME ($FLAVOUR build, access: $LABEL, commit $COMMIT)"
echo "Install:  $CLI install -n dist/$NAME -t <device name from 'sdb devices'>"
