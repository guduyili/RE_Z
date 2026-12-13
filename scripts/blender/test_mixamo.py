"""Run inside Blender to exercise two synthetic animation clips without external assets."""
from __future__ import annotations

import sys
from pathlib import Path
from tempfile import TemporaryDirectory


def fixture(folder: Path) -> None:
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.object.armature_add(enter_editmode=True)
    rig = bpy.context.object
    root = rig.data.edit_bones[0]
    root.name = "mixamorigSpine1"
    for i, name in enumerate(("Head", "LeftLeg", "RightLeg")):
        part = rig.data.edit_bones.new("mixamorig" + name)
        part.head, part.tail = (i, 0, 1), (i, 0, 2)
        part.parent = root
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12)
    mesh = bpy.context.object
    mesh.parent = rig
    mesh.modifiers.new("Rig", "ARMATURE").object = rig
    mesh.vertex_groups.new(name="mixamorigSpine1").add(range(len(mesh.data.vertices)), 1, "REPLACE")
    bpy.ops.export_scene.gltf(filepath=str(folder / "base.glb"))
    clips = folder / "clips"
    clips.mkdir()
    bone = rig.pose.bones["mixamorigHead"]
    for i, name in enumerate(("Idle", "Walk")):
        for frame in (1, 10):
            bone.location.x = frame * (i+1) * .02
            bone.keyframe_insert(data_path="location", frame=frame)
        bpy.ops.export_scene.gltf(filepath=str(clips / f"{name}.glb"))
        rig.animation_data_clear()
        for action in list(bpy.data.actions):
            bpy.data.actions.remove(action)


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    with TemporaryDirectory() as temp:
        root_dir = Path(temp)
        fixture(root_dir)
        from merge_mixamo import merge
        from verify_glb import read_glb, triangles
        path = root_dir / "actor.glb"
        merge(root_dir / "base.glb", root_dir / "clips", path, 220)
        result = read_glb(path)
        assert len(result["skins"]) == 1, result["skins"]
        assert {a["name"] for a in result["animations"]} == {"Idle", "Walk"}, result["animations"]
        assert 0 < triangles(result) <= 220, triangles(result)
