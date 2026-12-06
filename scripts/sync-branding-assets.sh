#!/usr/bin/env bash
set -euo pipefail

# Regenerates web & Android branding assets from the master MNEMOSYNE logo and icon.
# Usage:
#   ./scripts/sync-branding-assets.sh [path/to/full-logo.png] [path/to/icon-512.png]

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOGO_SRC="${1:-$ROOT_DIR/public/branding/mnemosyne-logo.png}"
ICON_SRC="${2:-$ROOT_DIR/public/branding/mnemosyne-icon.png}"

if ! command -v convert >/dev/null 2>&1; then
  echo "ImageMagick 'convert' is required to regenerate density PNGs." >&2
  exit 1
fi

mkdir -p "$ROOT_DIR/public/branding" "$ROOT_DIR/android/app/src/main/res/drawable-nodpi"

if [ "$LOGO_SRC" != "$ROOT_DIR/public/branding/mnemosyne-logo.png" ]; then
  convert "$LOGO_SRC" -resize 1024x1024 "$ROOT_DIR/public/branding/mnemosyne-logo.png"
fi
convert "$LOGO_SRC" -resize 512x512 "$ROOT_DIR/android/app/src/main/res/drawable-nodpi/mnemosyne_logo.png"

if [ "$ICON_SRC" != "$ROOT_DIR/public/branding/mnemosyne-icon.png" ]; then
  convert "$ICON_SRC" -resize 512x512 "$ROOT_DIR/public/branding/mnemosyne-icon.png"
fi
convert "$ICON_SRC" -resize 64x64 "$ROOT_DIR/public/favicon.png"

sync_density() {
  local density=$1
  local size=$2
  local dir="$ROOT_DIR/android/app/src/main/res/mipmap-$density"
  mkdir -p "$dir"
  convert "$ICON_SRC" -resize "${size}x${size}" "$dir/ic_launcher.png"
  convert "$ICON_SRC" -resize "${size}x${size}" -alpha set \
    \( +clone -distort DePolar 0 -virtual-pixel HorizontalTile -background None -distort Polar 0 \) \
    -compose Dst_In -composite "$dir/ic_launcher_round.png" 2>/dev/null || \
    convert "$ICON_SRC" -resize "${size}x${size}" "$dir/ic_launcher_round.png"
}

sync_density mdpi 48
sync_density hdpi 72
sync_density xhdpi 96
sync_density xxhdpi 144
sync_density xxxhdpi 192

echo "Synced MNEMOSYNE branding assets into public/branding and android/app/src/main/res."
