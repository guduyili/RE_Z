#!/usr/bin/env bash
set -euo pipefail

# Cold Storage 04 (RE_Z) Blender GLB -> Production Asset Optimization Pipeline
# Enforces ARCHITECTURE.md Pitfall #3 & #6:
#   - Meshopt geometry compression
#   - KTX2 UASTC for lightmaps / AO / normal maps (prevents dark-gradient banding)
#   - Total output budget < 25 MB

RAW_DIR="${1:-assets-raw}"
OUT_DIR="${2:-public/assets}"
BUDGET_BYTES=$((25 * 1024 * 1024))

if [ ! -d "$RAW_DIR" ]; then
  echo "[assets:optimize] Raw Blender export directory '$RAW_DIR' not found."
  echo "Drop Blender .glb exports into '$RAW_DIR/' and re-run: npm run assets:optimize"
  exit 0
fi

mkdir -p "$OUT_DIR"
shopt -s nullglob
GLBS=("$RAW_DIR"/*.glb)

if [ ${#GLBS[@]} -eq 0 ]; then
  echo "[assets:optimize] No .glb files found in '$RAW_DIR/'."
  exit 0
fi

for src in "${GLBS[@]}"; do
  base="$(basename "$src")"
  dst="$OUT_DIR/$base"
  echo "[assets:optimize] Optimizing $src -> $dst (Meshopt + KTX2 UASTC)..."
  npx --yes @gltf-transform/cli optimize "$src" "$dst" \
    --compress meshopt \
    --texture-compress ktx2 \
    --texture-size 1024
done

TOTAL_BYTES=$(find "$OUT_DIR" -type f -exec stat -f%z {} + 2>/dev/null | awk '{s+=$1} END {print s+0}')
TOTAL_MB=$(awk "BEGIN {printf \"%.2f\", $TOTAL_BYTES / 1048576}")
echo "[assets:optimize] Total optimized asset size: ${TOTAL_MB} MB (budget: 25.00 MB)"

if [ "$TOTAL_BYTES" -gt "$BUDGET_BYTES" ]; then
  echo "[assets:optimize] ERROR: Asset bundle exceeds 25 MB budget!" >&2
  exit 1
fi
