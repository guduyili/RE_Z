"""Standalone CI checks for the flat, Y-up level and centered prop export contract."""
from __future__ import annotations

import argparse
import json
import math
import struct
from pathlib import Path

from typing import TypeVar
from blueprint import ROOT, colliders, load_blueprint
from contracts import Blueprint, Document, Node, Primitive, check

T = TypeVar("T")

BUDGET = 25 * 1024 * 1024
LIGHTS = "KHR_lights_punctual"


def require(ok: bool, rule: str, actual: object, expected: str) -> None:
    if not ok:
        raise ValueError(f"Rule[{rule}] {actual!r}, expected {expected}")


def read_glb(path: Path) -> Document:
    with path.open("rb") as stream:
        header = stream.read(20)
        require(len(header) == 20, "GLB_HEADER", len(header), "20 bytes")
        magic, version, size, length, kind = struct.unpack("<4sIII4s", header)
        require((magic, version, size, kind) == (b"glTF", 2, path.stat().st_size, b"JSON"),
                "GLB_HEADER", header, "glTF v2, matching file length, JSON first")
        require(length % 4 == 0 and 0 < length <= size - 20, "JSON_LENGTH", length, "aligned JSON in file")
        data: Document = json.loads(stream.read(length))
        check(data, Document, path.name)
        require(LIGHTS not in (*data.get("extensionsUsed", []), *data.get("extensionsRequired", []), *data.get("extensions", {})),
                "LIGHTS", path.name, "no punctual light extension")
        require(all(LIGHTS not in n.get("extensions", {}) for n in data["nodes"]), "LIGHTS", path.name, "no lights")
        return data


def at(items: list[T], index: int | None) -> T:
    require(type(index) is int and 0 <= index < len(items), "INDEX", index, f"integer in [0,{len(items)})")
    if index is None:
        raise ValueError("Rule[INDEX] missing accessor index, expected integer")
    return items[index]


def primitives(doc: Document, node: Node) -> list[Primitive]:
    return at(doc["meshes"], node["mesh"])["primitives"] if "mesh" in node else []


def triangles(doc: Document) -> int:
    total = 0
    for node in doc["nodes"]:
        for p in primitives(doc, node):
            require(p.get("mode", 4) == 4, "MODE", p, "triangles")
            count = at(doc["accessors"], p.get("indices", p["attributes"]["POSITION"]))["count"]
            require(type(count) is int and count % 3 == 0, "COUNT", count, "triangle list")
            total += count // 3
    return total


def flat_nodes(doc: Document) -> dict[str, Node]:
    scene = at(doc["scenes"], doc.get("scene", 0))
    nodes = [at(doc["nodes"], i) for i in scene["nodes"]]
    named = {node["name"]: node for node in nodes}
    require(len(named) == len(doc["nodes"]) == len(nodes), "ROOTS", len(named), "unique scene root nodes")
    return named


def mesh_bounds(doc: Document, node: Node) -> tuple[list[float], list[float]]:
    require("matrix" not in node and "rotation" not in node, "TRANSFORM", node, "applied rotation/scale")
    require(node.get("scale", [1]*3) == [1]*3, "SCALE", node, "unit scale")
    attrs = [at(doc["accessors"], p["attributes"]["POSITION"]) for p in primitives(doc, node)]
    require(bool(attrs), "MESH", node, "one or more primitives")
    for attr in attrs:
        require("min" in attr and "max" in attr and len(attr["min"]) == 3 and len(attr["max"]) == 3,
                "BOUNDS", attr, "POSITION vec3 min/max")
    pos = node.get("translation", [0]*3)
    return ([min(a["min"][i] for a in attrs) + pos[i] for i in range(3)],
            [max(a["max"][i] for a in attrs) + pos[i] for i in range(3)])


def verify_nav(doc: Document, node: Node, data: Blueprint) -> None:
    lo, hi = mesh_bounds(doc, node)
    require(hi[0] > lo[0] and hi[2] > lo[2], "NAV_AREA", (lo, hi), "nonempty ground")
    for room in data["rooms"]["R04"]["areas"]:
        overlap = (lo[0] < room["maxX"] and hi[0] > room["minX"]
                   and lo[2] < room["maxZ"] and hi[2] > room["minZ"])
        require(not overlap, "NAV_R04", (lo, hi), "bounds outside safe room")


def verify_anchors(nodes: dict[str, Node], data: Blueprint) -> None:
    expected = {p["id"]: p["position"] for p in (*data["props"], *data["doors"])}
    expected.update({"SPAWN_" + k.upper(): v["position"] for k, v in data["zombies"].items()})
    expected.update({"LIGHT_" + v["room"]: v["position"] for v in data["emergencyLights"]})
    for name, item in expected.items():
        node = nodes.get(name)
        require(node is not None and "mesh" not in node, "ANCHOR", node, f"empty {name}")
        pos = nodes[name].get("translation", [0., 0., 0.])
        require(math.dist(pos, item) < 1e-5, "POSITION", pos, f"{name} at {item}")


def verify_level(doc: Document, data: Blueprint) -> None:
    nodes = flat_nodes(doc)
    verify_anchors(nodes, data)
    require("NAV_WALKABLE" in nodes, "NAV", None, "NAV_WALKABLE")
    verify_nav(doc, nodes["NAV_WALKABLE"], data)
    for box in colliders(data):
        name = "COL_" + box["id"]
        require(name in nodes, "COLLIDER", None, name)
        lo, hi = mesh_bounds(doc, nodes[name])
        require(all(a < b for a, b in zip(lo, hi)), "VOLUME", (lo, hi), f"positive extents for {name}")
    visual = [p for k, n in nodes.items() if not k.startswith("COL_") and k != "NAV_WALKABLE"
              for p in primitives(doc, n)]
    require(0 < len(visual) <= 18, "BATCHES", len(visual), "1..18 material batches")
    for p in visual:
        for key in ("TEXCOORD_0", "TEXCOORD_1"):
            uv = at(doc["accessors"], p["attributes"].get(key))
            position = at(doc["accessors"], p["attributes"]["POSITION"])
            require(uv["type"] == "VEC2" and uv["count"] == position["count"], "UV", uv, key)
    scene = at(doc["scenes"], doc.get("scene", 0))
    ref = scene.get("extras", {}).get("lightMap")
    require(ref == {"url": "cold-storage-b2-lightmap.png", "intensity": .72}, "LIGHTMAP", ref, "B2 PNG at 0.72")


def verify_props(doc: Document, data: Blueprint) -> None:
    nodes = flat_nodes(doc)
    for prop in data["props"]:
        name = prop["id"]
        require(name in nodes, "PROP", None, name)
        lo, hi = mesh_bounds(doc, nodes[name])
        expected = [n / 2 for n in prop["size"]]
        require(math.dist(hi, expected) < 1e-5 and math.dist(lo, [-n for n in expected]) < 1e-5,
                "PROP_SIZE", (lo, hi), f"{name} centered, half extents {expected}")


def verify_character(doc: Document, name: str, expected_clips: int, max_tris: int, need_hand: bool) -> None:
    skins = doc.get("skins", [])
    require(len(skins) == 1, "CHAR_SKIN", len(skins), f"{name} single SkinnedMesh")
    animations = doc.get("animations", [])
    require(len(animations) >= expected_clips, "CHAR_ANIMS", len(animations), f"{name} >= {expected_clips} actions")
    node_names = {node.get("name", "") for node in doc["nodes"]}
    required = {"mixamorigHips", "mixamorigSpine1", "mixamorigHead", "mixamorigLeftLeg", "mixamorigRightLeg"}
    if need_hand:
        required.add("mixamorigRightHand")
    missing = sorted(required - node_names)
    require(not missing, "CHAR_BONES", missing, f"{name} standard Mixamo bones")
    count = triangles(doc)
    require(0 < count < max_tris, "CHAR_TRIS", count, f"{name} < {max_tris}")
    print(f"{name}: {len(doc['nodes'])} nodes, {count} triangles, {len(animations)} animations")


def verify(directory: Path) -> None:
    data = load_blueprint()
    total = sum(p.stat().st_size for p in directory.rglob("*") if p.is_file())
    require(total < BUDGET, "BUDGET", total, f"less than {BUDGET} bytes")
    lightmap = directory / "cold-storage-b2-lightmap.png"
    header = lightmap.read_bytes()[:24]
    require(header.startswith(b"\x89PNG\r\n\x1a\n") and header[16:] == struct.pack(">II", 1024, 1024),
            "LIGHTMAP_PNG", header, "1024 x 1024 PNG")
    for name, callback in (("cold-storage-b2", verify_level), ("props-pack", verify_props)):
        doc = read_glb(directory / f"{name}.glb")
        callback(doc, data)
        count = triangles(doc)
        if name == "cold-storage-b2":
            require(count < 120000, "LEVEL_TRIS", count, "<120000")
        print(f"{name}: {len(doc['nodes'])} nodes, {count} triangles")
    for name, clips, max_tris, need_hand in (
        ("zombie-staff", 8, 5000, False),
        ("zombie-supervisor", 8, 5500, False),
        ("player-chenyu", 7, 5500, True),
    ):
        char_path = directory / f"{name}.glb"
        require(char_path.exists(), "CHAR_FILE", str(char_path), "exported character GLB")
        verify_character(read_glb(char_path), name, clips, max_tris, need_hand)
    for path in directory.glob("wpn-*.glb"):
        count = triangles(read_glb(path))
        require(count < 6000, "MODEL_TRIS", count, "<6000")
    print(f"Bundle: {total} bytes / {BUDGET}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path, nargs="?", default=ROOT / "public/assets")
    verify(parser.parse_args().directory)
