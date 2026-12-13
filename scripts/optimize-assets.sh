#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RAW_DIR="${1:-assets-raw}"
OUT_DIR="${2:-public/assets}"
shopt -s nullglob
glbs=("$RAW_DIR"/*.glb)
maps=("$RAW_DIR"/*lightmap*.{png,webp,ktx2})
mkdir -p "$OUT_DIR"
if [[ "$RAW_DIR" -ef "$OUT_DIR" ]]; then
  echo "Raw and optimized directories must differ: $RAW_DIR" >&2
  exit 1
fi
if ((${#glbs[@]})); then
  BLENDER="${BLENDER:-$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)}"
  codec=webp
  if command -v ktx >/dev/null || command -v toktx >/dev/null; then
    codec=ktx2
    mkdir -p "$OUT_DIR/basis"
    cp "$ROOT"/node_modules/three/examples/jsm/libs/basis/basis_transcoder.{js,wasm} "$OUT_DIR/basis/"
  fi
  echo "Optimizing ${#glbs[@]} GLBs with Meshopt + $codec"
  "$BLENDER" --background --factory-startup --python-exit-code 1 \
    --python "$ROOT/scripts/blender/optimize.py" -- "$RAW_DIR" "$OUT_DIR" \
    --compress meshopt --texture-compress "$codec" --texture-size 1024
fi
if ((${#maps[@]})); then
  cp "${maps[@]}" "$OUT_DIR/"
fi
python3 - "$OUT_DIR" <<'PY'
from pathlib import Path
import sys
total = sum(p.stat().st_size for p in Path(sys.argv[1]).rglob("*") if p.is_file())
print(f"Total assets: {total} bytes")
if total >= 25 * 1024 * 1024:
    sys.exit(f"Rule[BUDGET] {total} bytes, expected <25 MiB")
PY
