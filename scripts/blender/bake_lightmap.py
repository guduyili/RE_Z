from __future__ import annotations

import bpy
import numpy as np
from mathutils import Vector
from contracts import Blueprint, Light
from numpy.typing import NDArray
from blueprint import RAW
from coords import link, to_blender_pos

MAP = "UVMap_Lightmap"
FILE = "cold-storage-b2-lightmap.png"
SIZE = 1024


def unwrap(objects: list[bpy.types.Object]) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
        obj.data.uv_layers.new(name=MAP, do_init=False)
        obj.data.uv_layers.active_index = 1
    bpy.context.view_layer.objects.active = objects[0]
    # One multi-object edit operation, hence one atlas rather than one atlas per material.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.003, margin_method="SCALED")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(shape_method="AABB", margin_method="ADD", margin=.0015, rotate_method="CARDINAL")
    bpy.ops.object.mode_set(mode="OBJECT")


def configure_cycles(scene: bpy.types.Scene) -> None:
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.device = "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.refresh_devices()
        for device in prefs.devices:
            device.use = device.type == "METAL"
            if device.use:
                scene.cycles.device = "GPU"
    except (TypeError, RuntimeError, AttributeError) as error:
        print(f"Metal unavailable, using CPU: {error}")


def bake_pass(scene: bpy.types.Scene, kind: str, image: bpy.types.Image) -> NDArray[np.float32]:
    options = {"type": kind, "uv_layer": MAP, "margin": 2, "margin_type": "EXTEND", "use_clear": True}
    if kind == "DIFFUSE":
        options["pass_filter"] = {"DIRECT"}
    try:
        result = bpy.ops.object.bake(**options)
    except RuntimeError as error:
        if scene.cycles.device == "CPU":
            raise
        print(f"Metal bake failed, retrying on CPU: {error}")
        scene.cycles.device = "CPU"
        result = bpy.ops.object.bake(**options)
    if "FINISHED" not in result:
        raise RuntimeError(f"Rule[BAKE] {kind} returned {result}, expected FINISHED")
    pixels = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(-1, 4)[:, :3].copy()


def bake(scene: bpy.types.Scene, objects: list[bpy.types.Object], safe: Light) -> NDArray[np.float32]:
    scene.world.light_settings.distance = 1.8
    scene.world.use_nodes = False
    scene.world.color = (0, 0, 0)
    target = bpy.data.images.new("Bake", width=SIZE, height=SIZE, float_buffer=True, is_data=True)
    active = []
    for obj in objects:
        nodes = obj.active_material.node_tree.nodes
        node = nodes.new("ShaderNodeTexImage")
        node.image = target
        nodes.active = node
        active.append((nodes, node))
    lamp = link("Darkroom", bpy.data.lights.new("Safe glow", "POINT"))
    lamp.location = to_blender_pos(*safe["position"])
    lamp.data.color = (1, .16, .09)
    lamp.data.shadow_soft_size = .45
    lamp.data.energy = 0
    try:
        ao = bake_pass(scene, "AO", target)
        lamp.data.energy = 44
        warm = bake_pass(scene, "DIFFUSE", target)
        if not np.isfinite(ao).all() or ao.max() <= 0 or warm.max() <= 0:
            raise RuntimeError(f"Rule[ATLAS] AO={ao.max()}, glow={warm.max()}, expected positive finite samples")
        # Three's lightMap is additive irradiance. Keep the outage dark.
        return ao * (.105 + np.clip(warm, 0, .6))
    finally:
        bpy.data.objects.remove(lamp, do_unlink=True)
        for nodes, node in active:
            nodes.remove(node)
        bpy.data.images.remove(target)


def lightmap(objects: list[bpy.types.Object], safe: Light, skip: bool) -> None:
    scene = bpy.context.scene
    unwrap(objects)
    configure_cycles(scene)
    rgb = .105 if skip else bake(scene, objects, safe)
    rgba = np.ones((SIZE * SIZE, 4), dtype=np.float32)
    rgba[:, :3] = 1.055 * np.power(rgb, 1 / 2.4) - .055
    image = bpy.data.images.new("Lightmap", width=SIZE, height=SIZE, alpha=False)
    image.pixels.foreach_set(rgba.clip(0, 1).ravel())
    image.filepath_raw = str(RAW / FILE)
    image.file_format = "PNG"
    image.save()
    for obj in objects:
        obj.data.uv_layers.active_index = 0
        obj.data.uv_layers[0].active_render = True
    scene["lightMap"] = {"url": FILE, "intensity": .72}


def previews(data: Blueprint) -> None:
    scene = bpy.context.scene
    scene.cycles.samples = 5
    scene.cycles.use_denoising = True
    scene.world.color = (.035, .04, .045)
    scene.render.resolution_x, scene.render.resolution_y = 800, 450
    scene.render.resolution_percentage = 100
    camera = link("Preview", bpy.data.cameras.new("Preview"))
    camera.data.lens = 19
    scene.camera = camera
    for light in data["emergencyLights"]:
        lamp = link("Preview", bpy.data.lights.new("Preview", "POINT"))
        lamp.location = to_blender_pos(*light["position"])
        lamp.data.energy = 350
        lamp.data.color = (1, .23, .13) if light["room"] == "R04" else (.62, .81, 1)
        lamp.data.shadow_soft_size = .65
    views = {"R01": ((3, 1.58, 3), (-3, 1.3, -2)), "R02": ((-6.5, 1.6, 3), (-6.5, 1.5, -6)),
             "R04": ((-14, 1.6, -3), (-18, 1.25, -8)), "R05": ((6.5, 1.6, -3), (10.4, 1.62, 2.5)),
             "R06": ((1, 1.6, -5), (6, 1.4, -9))}
    (RAW / "previews").mkdir(exist_ok=True)
    for room, (eye, focus) in views.items():
        camera.location = to_blender_pos(*eye)
        camera.rotation_euler = (Vector(to_blender_pos(*focus)) - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(RAW / "previews" / f"{room}.png")
        bpy.ops.render.render(write_still=True)
