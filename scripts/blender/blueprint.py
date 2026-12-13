"""Validated data shared by the background builders and the standalone CI check."""
from __future__ import annotations

import json
from contracts import Blueprint, Prop, Structure, check
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "assets-raw"
Rect = tuple[float, float, float, float]
ROOM_IDS = {f"R{i:02}" for i in range(1, 7)}
Geometry = Structure | Prop


def validate_structure(data: object) -> None:
    check(data, Blueprint, "blueprint")


def validate_domain(data: Blueprint) -> None:
    counts = ((len(data["doors"]), 4), (len(data["zombies"]), 5), (len(data["emergencyLights"]), 6))
    for actual, count in counts:
        if actual != count:
            raise ValueError(f"Rule[COUNT] actual={actual}, expected {count} anchors")
    for ids in (set(data["rooms"]), {light["room"] for light in data["emergencyLights"]}):
        if ids != ROOM_IDS:
            raise ValueError(f"Rule[ROOMS] {ids}, expected {ROOM_IDS}")
    unique_ids([p["id"] for p in data["props"]])
    unique_ids([b["id"] for b in data["levelBoxes"]])
    unique_ids([p["id"] for p in data["passages"]])
    for door in data["doors"]:
        if door not in data["passages"]:
            raise ValueError(f"Rule[PASSAGE] {door}, expected matching passage")
    for item in (*data["props"], *data["zombies"].values()):
        if item["room"] not in ROOM_IDS:
            raise ValueError(f"Rule[ROOM] {item}, expected room in {ROOM_IDS}")


def unique_ids(names: list[str]) -> None:
    if len(names) != len(set(names)):
        raise ValueError(f"Rule[UNIQUE] {names}, remove duplicate IDs")


def load_blueprint() -> Blueprint:
    data: Blueprint = json.loads(Path(__file__).with_name("blueprint.json").read_text(encoding="utf8"))
    validate_structure(data)
    validate_domain(data)
    return data


def bounds(box: Geometry) -> Rect:
    x, _, z = box["position"]
    w, _, d = box["size"]
    return x - w / 2, x + w / 2, z - d / 2, z + d / 2


def subtract(rect: Rect, obstacle: Rect) -> Iterator[Rect]:
    a, b, c, d = rect
    x, y, z, w = obstacle
    left, right, top, bottom = max(a, x), min(b, y), max(c, z), min(d, w)
    if left >= right or top >= bottom:
        yield rect
        return
    for part in ((a, left, c, d), (right, b, c, d), (left, right, c, top), (left, right, bottom, d)):
        if part[1] - part[0] > 1e-5 and part[3] - part[2] > 1e-5:
            yield part


def colliders(data: Blueprint) -> list[Geometry]:
    return [*data["levelBoxes"], *(p for p in data["props"] if p.get("solid"))]


def navigation_bounds(box: Geometry) -> Rect:
    # A 16 cm wall can disappear when both floor edges round into adjacent
    # 15 cm Recast cells. Leave two cells across its normal, never along the jamb.
    a, b, c, d = bounds(box)
    if box.get("kind") == "wall":
        if box["id"].startswith("wall-x-"):
            c, d = min(c, box["position"][2] - .16), max(d, box["position"][2] + .16)
        else:
            a, b = min(a, box["position"][0] - .16), max(b, box["position"][0] + .16)
    return a, b, c, d


def navigation_rectangles(data: Blueprint) -> Iterator[Rect]:
    # Recast consumes just NAV, so cut out the actual walls and furniture at foot height.
    obstacles = [navigation_bounds(b) for b in colliders(data) if b.get("kind") != "floor"
                 and b["position"][1] - b["size"][1] / 2 < 1.8]
    for name, room in data["rooms"].items():
        if name == "R04":
            continue
        for a in room["areas"]:
            parts = [(a["minX"], a["maxX"], a["minZ"], a["maxZ"])]
            for obstacle in obstacles:
                parts = [piece for rect in parts for piece in subtract(rect, obstacle)]
            yield from merge_rows(parts)


def merge_rows(parts: list[Rect]) -> Iterator[Rect]:
    row = None
    for a, b, c, d in sorted(parts, key=lambda r: (r[2], r[3], r[0])):
        if row and row[1:] == (a, c, d):
            row = (row[0], b, c, d)
        else:
            if row:
                yield row
            row = (a, b, c, d)
    if row:
        yield row
