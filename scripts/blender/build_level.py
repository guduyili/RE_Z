from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bake_lightmap import lightmap, previews
from blueprint import RAW, colliders, load_blueprint, navigation_rectangles
from contracts import Area, Blueprint
from coords import Batch, Vec, anchor, link, to_blender_door_yaw, to_blender_pos
from materials_pbr import NAMES, pbr, surface


def structure(data: Blueprint, batches: dict[str, Batch]) -> None:
    safe = data["rooms"]["R04"]["areas"]
    for box in data["levelBoxes"]:
        pos, size = box["position"], box["size"]
        x, y, z = pos
        match box["kind"]:
            case "floor":
                dry = any(a["minX"] < x < a["maxX"] and a["minZ"] < z < a["maxZ"] for a in safe)
                batches["SafeRoomFloor" if dry else "WetConcrete"].box(pos, size, 0)
            case "wall":
                batches["TileWall"].box(pos, size, 0)
                if y - size[1] / 2 < .01:
                    w, _, d = size
                    batches["RustedSteel"].box((x, .09, z), (w + .014, .18, d + .014), .004)
            case "ceiling":
                batches["Ceiling"].box(pos, size, 0)
            case "frame":
                batches["FrostMetal"].box(pos, size)
    for opening in data["passages"]:
        if opening["height"] >= data["roomHeight"]:
            continue
        x, _, z = opening["position"]
        lintel = (opening["width"] + .18, .12, .22)
        batches["TrimIndustrial"].box((x, opening["height"] + .06, z), lintel, yaw=to_blender_door_yaw(opening["axis"]))


def services(area: Area, batches: dict[str, Batch], height: float) -> None:
    steel, frost = batches["RustedSteel"], batches["FrostMetal"]
    x, z = (area["minX"] + area["maxX"]) / 2, (area["minZ"] + area["maxZ"]) / 2
    w, d = area["maxX"] - area["minX"], area["maxZ"] - area["minZ"]
    vertical = d > w
    axis, length = ("z", d) if vertical else ("x", w)

    def point(u: float, h: float, v: float) -> Vec:
        return (x + v, height - h, z + u) if vertical else (x + u, height - h, z + v)

    def beam(u: float, h: float, v: float, a: float, b: float, c: float) -> None:
        steel.box(point(u, h, v), (c, b, a) if vertical else (a, b, c), 0)

    for v in (-.94, -.67):
        frost.pipe(point(0, .24, v), .075, length, axis)
    for v in (.61, .97):
        beam(0, .19, v, length, .11, .035)
    for i in range(math.ceil(length / .35)):
        beam(-length / 2 + .17 + i * .35, .23, .79, .06, .025, .35)
    for i in range(math.floor(length / 2)):
        u = 1 + i * 2 - length / 2
        for v in (-.94, -.67):
            steel.pipe(point(u, .24, v), .105, .065, axis)
        for v in (-1.12, -.49):
            steel.pipe(point(u, .18, v), .012, .36, "y", 6)
        beam(u, .37, -.805, .055, .035, .69)
    beam(0, .045, -.01, 1.28, .09, .76)
    for i in range(13):
        beam((i - 6) * .09, .11, -.01, .04, .065, .71)


def wayfinding(data: Blueprint, batches: dict[str, Batch]) -> None:
    # Flush enamel wall bands and two-digit segmented room plaques above head height.
    paint = batches["Enamel"]
    for box in data["levelBoxes"]:
        if box["kind"] != "wall" or box["size"][1] < 3:
            continue
        x, _, z = box["position"]
        w, _, d = box["size"]
        thick = data["wallThickness"] + .008
        for y, h in ((1.13, .088), (1.215, .018)):
            size = (w, h, thick) if box["id"].startswith("wall-x-") else (thick, h, d)
            paint.box((x, y, z), size, 0)
    digits = ("abcdef", "bc", "abged", "abgcd", "fgbc", "afgcd", "afgecd")
    segments = {"a": (0, .155), "b": (.08, .078), "c": (.08, -.078), "d": (0, -.155),
                "e": (-.08, -.078), "f": (-.08, .078), "g": (0, 0)}
    for room_id, room in data["rooms"].items():
        number = int(room_id[1:])
        area = room["areas"][0]
        x = (area["minX"] + area["maxX"]) / 2
        z = area["minZ"] + data["wallThickness"] / 2
        if number == 5:
            x = area["minX"] + 1
        if number == 2:
            x = data["rooms"]["R02"]["areas"][1]["minX"] + 1.1
        paint.box((x, 2.42, z + .025), (.84, .56, .05))
        for center, digit in ((x - .139, 0), (x + .139, number)):
            for key in digits[digit]:
                dx, dy = segments[key]
                size = (.132, .03, .008) if not dx else (.03, .121, .008)
                batches["Ivory"].box((center + dx, 2.42 + dy, z + .054), size, 0)


def details(data: Blueprint, batches: dict[str, Batch]) -> None:
    steel, frost = batches["RustedSteel"], batches["FrostMetal"]
    for room in data["rooms"].values():
        for area in room["areas"]:
            services(area, batches, data["roomHeight"])
    for room_id in ("R01", "R03", "R04", "R05", "R06"):
        a = data["rooms"][room_id]["areas"][0]
        for x, sx in ((a["minX"], 1), (a["maxX"], -1)):
            z = a["minZ"]
            steel.box((x + sx * .096, 1.6, z + .18), (.03, 3.2, .2), .005)
            steel.box((x + sx * .18, 1.6, z + .096), (.2, 3.2, .03), .005)
    for i in range(19):
        length = 1.8 + .93 * math.sin(i * 4.9)
        batches["Stain"].box((-3.25 + math.sin(i) * .36, .001 + i * .00009, 1.9 + .026 * i),
                              (length, .001, .009 + .038 * math.cos(i)**2), 0, .31)
    for i in range(4):
        x = 2.8 + 1.5 * i
        batches["Glass"].box((x, 1.45, -10.82), (1.46, 2.75, .04), 0)
        frost.box((x - .75, 1.48, -10.82), (.055, 2.96, .09))
    frost.box((8.05, 1.48, -10.82), (.055, 2.96, .09))
    for y in (.11, 1.17, 2.84):
        frost.box((5.05, y, -10.82), (6, .06, .085))
    frost.box((7.3, 2.32, 3.58), (3.4, 1.12, .62))
    for x in (6.32, 7.3, 8.28):
        steel.pipe((x, 2.32, 3.24), .44, .09, "z", 28)
        for i in range(11):
            frost.box((x, 1.97 + i * .07, 3.17), (.86, .027, .055), 0)


def architecture(data: Blueprint) -> list[bpy.types.Object]:
    materials = {name: pbr(name) for name in NAMES if name != "DarkWood"}
    materials.update(Ceiling=surface("Ceiling", (.125, .16, .17, 1), .22),
                     Glass=surface("Glass", (.37, .54, .57, .56)), Stain=surface("Stain", (.092, .009, .005, 1)))
    materials.update(Enamel=surface("Enamel", (.025, .105, .118, 1), .34),
                     Ivory=surface("Ivory", (.83, .74, .54, 1), .06))
    batches = {key: Batch() for key in materials}
    structure(data, batches)
    details(data, batches)
    wayfinding(data, batches)
    return [batches[key].finish("B2_" + key, material, {"TileWall": 3.2, "WetConcrete": 5.6, "TrimIndustrial": .9}.get(key, 2.4))
            for key, material in materials.items()]


def logic(data: Blueprint) -> None:
    for box in colliders(data):
        batch = Batch(0)
        batch.box(box["position"], box["size"])
        batch.finish("COL_" + box["id"]).hide_render = True
    vertices: list[Vec] = []
    faces: list[tuple[int, ...]] = []
    for a, b, c, d in navigation_rectangles(data):
        faces.append(tuple(range(len(vertices), len(vertices) + 4)))
        vertices.extend([(a, -d, 0), (b, -d, 0), (b, -c, 0), (a, -c, 0)])
    mesh = bpy.data.meshes.new("Navigation")
    mesh.from_pydata(vertices, [], faces)
    link("NAV_WALKABLE", mesh).hide_render = True
    for door in data["doors"]:
        anchor(door["id"], door["position"], to_blender_door_yaw(door["axis"]))
    for key, spawn in data["zombies"].items():
        anchor("SPAWN_" + key.upper(), spawn["position"], spawn["yaw"])
    for light in data["emergencyLights"]:
        anchor("LIGHT_" + light["room"], light["position"])
    for prop in data["props"]:
        anchor(prop["id"], prop["position"])


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-bake", action="store_true")
    parser.add_argument("--render-previews", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    data = load_blueprint()
    RAW.mkdir(exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("B2")
    scene.unit_settings.system = "METRIC"
    objects = architecture(data)
    lightmap(objects, next(light for light in data["emergencyLights"] if light["room"] == "R04"), args.skip_bake)
    logic(data)
    bpy.ops.export_scene.gltf(filepath=str(RAW / "cold-storage-b2.glb"), export_format="GLB",
                              export_yup=True, export_extras=True, export_apply=True, export_lights=False,
                              export_cameras=False, export_animations=False)
    if args.render_previews:
        from build_props_weapons import props
        for prop, obj in zip(data["props"], props(data), strict=True):
            obj.location = to_blender_pos(*prop["position"])
        previews(data)


if __name__ == "__main__":
    main()
