"""Standard-library runtime contracts for Blender's embedded Python and standalone CI."""
from __future__ import annotations

import math
from functools import lru_cache
from typing import Annotated, Literal, TypedDict, get_args, get_origin, get_type_hints, is_typeddict

Position = Annotated[list[float], "vec"]
Size = Annotated[list[float], "size"]
Positive = Annotated[float, "positive"]


class Area(TypedDict):
    minX: float
    minZ: float
    maxX: float
    maxZ: float


class Room(TypedDict):
    areas: list[Area]
    floor: str
    wall: str
    entry: Position
    name: str


class Anchor(TypedDict):
    position: Position
    room: str


class Zombie(Anchor):
    yaw: float


class Light(Anchor):
    color: str
    before: float
    after: float


class Clue(Anchor):
    text: str


class Passage(TypedDict):
    position: Position
    id: str
    axis: Literal["x", "z"]
    width: Positive
    height: Positive
    rooms: list[str]


class Door(Passage):
    label: str


class OptionalProp(TypedDict, total=False):
    solid: bool


class Box(TypedDict):
    position: Position
    id: str
    size: Size
    color: str


class Prop(Box, OptionalProp):
    room: str


class Structure(Box):
    kind: Literal["floor", "ceiling", "wall", "frame"]


class Blueprint(TypedDict):
    rooms: dict[str, Room]
    roomHeight: Positive
    wallThickness: Positive
    levelBoxes: list[Structure]
    passages: list[Passage]
    doors: list[Door]
    props: list[Prop]
    emergencyLights: list[Light]
    zombies: dict[str, Zombie]
    sampleClues: dict[str, Clue]


class Node(TypedDict, total=False):
    name: str
    mesh: int
    translation: Position
    scale: Position
    extensions: dict[str, object]


class Primitive(TypedDict, total=False):
    attributes: dict[str, int]
    indices: int
    mode: int


class Mesh(TypedDict):
    primitives: list[Primitive]


class Accessor(TypedDict, total=False):
    count: int
    type: str
    min: list[float]
    max: list[float]


class Scene(TypedDict, total=False):
    nodes: list[int]
    extras: dict[str, object]


class Asset(TypedDict):
    version: Literal["2.0"]


class Extras(TypedDict, total=False):
    scene: int
    extensions: dict[str, object]
    extensionsUsed: list[str]
    extensionsRequired: list[str]
    skins: list[object]
    animations: list[dict[str, object]]


class Document(Extras):
    asset: Asset
    scenes: list[Scene]
    nodes: list[Node]
    meshes: list[Mesh]
    accessors: list[Accessor]


@lru_cache(maxsize=None)
def fields(contract: type) -> dict[str, object]:
    return get_type_hints(contract, include_extras=True)


def scalar(value: object, rule: object) -> bool:
    if rule is str:
        return isinstance(value, str) and bool(value)
    if rule is bool:
        return type(value) is bool
    if rule is int:
        return type(value) is int and value >= 0
    if rule is float:
        return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
    if get_origin(rule) is Literal:
        return value in get_args(rule)
    return rule is object


def bounded(value: object, spec: str) -> bool:
    if spec == "positive":
        return isinstance(value, (int, float)) and value > 0
    if not isinstance(value, list) or len(value) != 3:
        return False
    return spec == "vec" or all(x > 0 for x in value)


def check_fields(value: dict[str, object], rule: type, path: str) -> None:
    required = getattr(rule, "__required_keys__")
    for key, spec in fields(rule).items():
        if key in value or key in required:
            check(value.get(key), spec, f"{path}.{key}")


def check(value: object, rule: object, path: str) -> None:
    kind, args = get_origin(rule), get_args(rule)
    if kind is Annotated:
        check(value, args[0], path)
        if bounded(value, args[1]):
            return
    elif isinstance(rule, type) and is_typeddict(rule) and isinstance(value, dict):
        check_fields(value, rule, path)
        return
    elif kind is dict and isinstance(value, dict):
        for key, item in value.items():
            check(item, args[1], f"{path}.{key}")
        return
    elif kind is list and isinstance(value, list) and value:
        for i, item in enumerate(value):
            check(item, args[0], f"{path}[{i}]")
        return
    elif scalar(value, rule):
        return
    raise ValueError(f"Rule[STRUCTURE] {path}={value!r}, expected {rule}")
