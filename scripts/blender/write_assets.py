"""Generate the typed defaults only for files that survived the publishing gates."""
from blueprint import ROOT


def write_assets() -> None:
    files = {
        "level": "cold-storage-b2.glb", "props": "props-pack.glb",
        "zombie": "zombie-staff.glb", "boss": "zombie-supervisor.glb", "player": "player-chenyu.glb",
        "pistol": "wpn-pistol.glb", "shotgun": "wpn-shotgun.glb", "ktx2": "basis/",
    }
    assets = ROOT / "public/assets"
    output = ROOT / "src/config/generatedAssets.ts"
    lines = ["// Updated after scripts/build-blender-assets.sh verifies the output.",
             "export const GENERATED_ASSETS = {"]
    for key, path in files.items():
        url = f"'/assets/{path}'" if (assets / path).exists() else "undefined"
        lines.append(f"  {key}: {url},")
    keys = " | ".join(repr(key) for key in files)
    lines.append(f"}} satisfies Record<{keys}, string | undefined>;")
    temp = output.with_suffix(".tmp")
    temp.write_text("\n".join(lines) + "\n", encoding="utf-8")
    temp.replace(output)


if __name__ == "__main__":
    write_assets()
