"""Use Blender 5.3's bundled glTF encoders offline, preserving named gameplay nodes."""
import argparse
import sys
from pathlib import Path

import bpy


def optimize(src: Path, dst: Path, texture: str, limit: int) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src.resolve()), import_scene_as_collection=False,
                              import_scene_extras=True, import_merge_material_slots=False)
    for image in bpy.data.images:
        if max(image.size) > limit:
            scale = limit / max(image.size)
            image.scale(*(max(1, round(n * scale)) for n in image.size))
    # Blender 5.3's default 12-bit shared exponent moves wall edges by millimetres.
    # This isolated background process only changes its in-memory encoder precision.
    from io_scene_gltf2.io.exp import meshopt
    if hasattr(meshopt, "EXP_FILTER_BITS"):
        meshopt.EXP_FILTER_BITS = 24
    bpy.ops.export_scene.gltf(
        filepath=str(dst.resolve()), export_format="GLB", export_yup=True, export_extras=True,
        export_cameras=False, export_lights=False, export_animations=True,
        export_animation_mode="ACTIONS", export_force_sampling=True,
        export_meshopt_compression_enable=True,
        export_meshopt_extension="EXT_meshopt_compression", export_image_format="AUTO" if texture == "ktx2" else "WEBP",
        export_image_add_compressed_images=texture == "ktx2", export_compressed_images_type="KTX2",
        export_use_ktx_compression=texture == "ktx2", export_image_quality=90,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--compress", choices=["meshopt"], required=True)
    parser.add_argument("--texture-compress", choices=["webp", "ktx2"], required=True)
    parser.add_argument("--texture-size", type=int, choices=[1024], required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    for path in sorted(args.source.glob("*.glb")):
        optimize(path, args.output / path.name, args.texture_compress, args.texture_size)
