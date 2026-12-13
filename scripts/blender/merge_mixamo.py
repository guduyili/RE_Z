"""Merge same-rig Mixamo files into named Actions on a single skinned character."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import bpy

REQUIRED = {"mixamorigHead", "mixamorigSpine1", "mixamorigLeftLeg", "mixamorigRightLeg"}


def import_rig(path: Path) -> tuple[bpy.types.Object, set[bpy.types.Object]]:
    existing = set(bpy.data.objects)
    if path.suffix.lower() == ".fbx":
        bpy.ops.wm.fbx_import(filepath=str(path.resolve()))
    elif path.suffix.lower() == ".glb":
        bpy.ops.import_scene.gltf(filepath=str(path.resolve()))
    else:
        raise ValueError(f"Rule[FORMAT] {path}, expected FBX or GLB")
    added = set(bpy.data.objects) - existing
    rigs = [o for o in added if o.type == "ARMATURE"]
    if len(rigs) != 1:
        raise ValueError(f"Rule[RIG] {path} has {len(rigs)} armatures, expected exactly one")
    rig = rigs[0]
    for bone in rig.data.bones:
        bone.name = bone.name.replace("mixamorig:", "mixamorig")
    missing = REQUIRED.difference(rig.data.bones.keys())
    if missing:
        raise ValueError(f"Rule[BONES] {path} missing {sorted(missing)}, expected Mixamo skeleton")
    return rig, added


def add_actions(target: bpy.types.Object, path: Path) -> None:
    before = set(bpy.data.actions)
    source, added = import_rig(path)
    actions = sorted(set(bpy.data.actions) - before, key=lambda a: a.name)
    if not actions:
        raise ValueError(f"Rule[ACTION] {path} has zero clips, expected animation with skin or skeleton")
    if set(source.data.bones.keys()) - set(target.data.bones.keys()):
        raise ValueError(f"Rule[RIG] {path} has extra bones, use the base skeleton")
    animation = target.animation_data_create()
    for action in actions:
        action.name = path.stem if len(actions) == 1 else f"{path.stem}_{action.name}"
        track = animation.nla_tracks.new()
        track.name = action.name
        strip = track.strips.new(action.name, int(action.frame_range[0]), action)
        if hasattr(strip, "action_slot") and action.slots:
            strip.action_slot = action.slots[0]
        track.mute = True
    for obj in added:
        bpy.data.objects.remove(obj, do_unlink=True)


def reduce_geometry(meshes: list[bpy.types.Object], target: int) -> None:
    count = sum(sum(len(p.vertices) - 2 for p in obj.data.polygons) for obj in meshes)
    if not count or target < 1:
        raise ValueError(f"Rule[TRIANGLES] count={count}, target={target}, expected positive values")
    if count <= target:
        return
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        modifier = obj.modifiers.new("Budget", "DECIMATE")
        modifier.ratio = .98 * target / count
        modifier.use_collapse_triangulate = True
        bpy.ops.object.modifier_move_to_index(modifier=modifier.name, index=0)
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        obj.select_set(False)


def merge(base: Path, anims: Path, output: Path, target: int) -> None:
    paths = sorted(p for p in anims.iterdir() if p.suffix.lower() in (".glb", ".fbx")
                   and p.resolve() not in (base.resolve(), output.resolve()))
    if not paths or output.resolve() == base.resolve():
        raise ValueError(f"Rule[INPUT] {paths}, {output}, need animation files and separate output")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rig, objects = import_rig(base)
    rig.animation_data_clear()
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    reduce_geometry([o for o in objects if o.type == "MESH"], target)
    for obj in objects:
        if obj.type in ("LIGHT", "CAMERA"):
            bpy.data.objects.remove(obj, do_unlink=True)
    for path in paths:
        add_actions(rig, path)
    output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(output.resolve()), export_format="GLB", export_yup=True,
                              export_lights=False, export_cameras=False, export_animations=True,
                              export_animation_mode="ACTIONS", export_force_sampling=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for flag in ("--base", "--anims", "--output"):
        parser.add_argument(flag, type=Path, required=True)
    parser.add_argument("--target-tris", type=int, default=12000)
    options = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    merge(options.base, options.anims, options.output, options.target_tris)
