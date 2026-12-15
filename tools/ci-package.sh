#!/usr/bin/env bash
# Signs and packages both builds on a CI machine with no desktop: run by
# .github/workflows/release-wgt.yml inside `dbus-run-session`, with the Tizen CLI on PATH.
#
# The Tizen CLI keeps certificate passwords in the desktop keyring (through secret-tool). With no
# keyring it asks for them at a prompt, and with a locked one it waits for ever, so this unlocks a
# keyring made for the run first. The author certificate is made here too and thrown away with the
# machine: each tester's installer (Apps2Samsung) or Tizen Studio signs the package again for their
# TV.
#
# Environment: as tools/package.sh (MOTIONTV_VERSION, MOTIONTV_RELEASE); TIZEN_PROFILE is set here.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

KEYRING="$(openssl rand -hex 16)"
PW="$(openssl rand -hex 16)"
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  echo "::add-mask::$KEYRING"
  echo "::add-mask::$PW"
fi
printf '%s' "$KEYRING" | gnome-keyring-daemon --unlock --components=secrets > /dev/null

tizen version
tizen certificate -a MotionTV -p "$PW" -n "MotionTV release build" -o MotionTV -f motiontv-release
P12="$(find "$HOME/tizen-studio-data/keystore" -name motiontv-release.p12 -print -quit)"
if [ -z "$P12" ]; then echo "tizen certificate made no motiontv-release.p12" >&2; exit 1; fi
tizen security-profiles add -n MotionTV -a "$P12" -p "$PW" < /dev/null
PROFILES="$(find "$HOME/tizen-studio-data" -name profiles.xml -print -quit)"
if [ -z "$PROFILES" ]; then echo "No profiles.xml after security-profiles add" >&2; exit 1; fi
tizen cli-config "profiles.path=$PROFILES"

export TIZEN_PROFILE=MotionTV
MOTIONTV_FLAVOUR=viewer bash "$ROOT/tools/package.sh" < /dev/null
MOTIONTV_FLAVOUR=developer bash "$ROOT/tools/package.sh" < /dev/null
