#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_ZIP="${1:-$ROOT/dist-itch.zip}"
BUDGET_BYTES=$((25 * 1024 * 1024))

cd "$ROOT"

echo "[1/3] Building relative-base production bundle for itch.io..."
npx vite build --base=./

echo "[2/3] Checking bundle completeness and <25 MiB budget..."
python3 - "$ROOT/dist" "$BUDGET_BYTES" <<'PY'
from pathlib import Path
import sys

dist = Path(sys.argv[1])
budget = int(sys.argv[2])
required = [
    "index.html",
    "assets/cold-storage-b2.glb",
    "assets/cold-storage-b2-lightmap.png",
    "assets/props-pack.glb",
    "assets/zombie-staff.glb",
    "assets/zombie-supervisor.glb",
    "assets/player-chenyu.glb",
]
missing = [rel for rel in required if not (dist / rel).is_file()]
if missing:
    sys.exit(f"Rule[ITCH_MISSING] missing required files in dist/: {missing}")

total = sum(p.stat().st_size for p in dist.rglob("*") if p.is_file())
mib = total / (1024 * 1024)
print(f"dist/ total size: {total} bytes ({mib:.2f} MiB / 25.00 MiB)")
if total >= budget:
    sys.exit(f"Rule[ITCH_BUDGET] dist/ is {total} bytes, expected < {budget}")
PY

echo "[3/3] Creating itch.io archive at $OUT_ZIP..."
rm -f "$OUT_ZIP"
(cd "$ROOT/dist" && zip -q -r "$OUT_ZIP" .)
ZIP_SIZE=$(python3 -c 'import os, sys; print(os.path.getsize(sys.argv[1]))' "$OUT_ZIP")
echo "Packaged $OUT_ZIP ($ZIP_SIZE bytes)"
