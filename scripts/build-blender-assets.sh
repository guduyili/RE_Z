#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export BLENDER="${BLENDER:-$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)}"
if [[ ! -x "$BLENDER" ]]; then
  echo "Blender not found at $BLENDER. Set BLENDER to the Blender 5.3.1 executable." >&2
  exit 1
fi
export PYTHONDONTWRITEBYTECODE=1
node scripts/export-blueprint.mjs
run_blender() {
  local script="$1"
  shift
  "$BLENDER" --background --factory-startup --python-exit-code 1 --python "scripts/blender/$script" -- "$@"
}
run_blender build_level.py "$@"
run_blender build_props_weapons.py
run_blender build_characters.py
stage="$(mktemp -d "${TMPDIR:-/tmp}/rez-assets.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
if [[ -d public/assets ]]; then cp -R public/assets/. "$stage/"; fi
bash scripts/optimize-assets.sh assets-raw "$stage"
python3 scripts/blender/verify_glb.py "$stage"
node scripts/blender/check-decoded.mjs "$stage"
mkdir -p public/assets
cp -R "$stage/." public/assets/
python3 scripts/blender/verify_glb.py
python3 scripts/blender/write_assets.py
