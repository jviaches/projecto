#!/bin/sh
# Starts Electron through zypak, which lets Chromium's sandbox work inside a Flatpak.
export TMPDIR="${XDG_RUNTIME_DIR}/app/${FLATPAK_ID}"
mkdir -p "$TMPDIR"
export ELECTRON_OZONE_PLATFORM_HINT=auto
exec zypak-wrapper /app/projecto/projecto "$@"
