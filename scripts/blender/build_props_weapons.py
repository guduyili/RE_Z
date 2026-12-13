"""Build independent, centered prop templates. Optional equipment GLBs stay external."""
from __future__ import annotations

import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blueprint import RAW, load_blueprint
from contracts import Blueprint
from coords import Batch, to_blender_size
from materials_pbr import pbr, surface


def desk(batch: Batch, w: float, h: float, d: float) -> None:
    batch.box((0, .45*h, 0), (w, .1*h, d))
    batch.box((0, .15*h, -.39*d), (.92*w, .46*h, .06*d))
    for sign in (-1, 1):
        x = sign * .42*w
        batch.box((x, -.05*h, 0), (.07*w, .9*h, .88*d))
        batch.box((x, -.47*h, 0), (.105*w, .06*h, .92*d))
    for x in (-.2*w, .2*w):
        batch.box((x, .27*h, 0), (.38*w, .24*h, .89*d))
        batch.box((x, .27*h, .46*d), (.14*w, .036*h, .06*d))


def cabinet(batch: Batch, w: float, h: float, d: float, safe: bool) -> None:
    batch.box((0, 0, -.1*d), (w, h, .8*d))
    batch.box((0, 0, .335*d), (.91*w, .91*h, .07*d))
    for sign in (-1, 1):
        batch.pipe((-.45*w, sign*.3*h, .365*d), .033*w, h*.17, "y")
    if safe:
        batch.pipe((-.14*w, 0, .42*d), .135*w, .15*d, "z", 24)
        batch.pipe((-.14*w, 0, .49*d), .086*w, .02*d, "z", 16)
        for i in range(4):
            for j in range(3):
                batch.box(((.17+.07*j)*w, (.14-i*.09)*h, .41*d), (.045*w, .054*h, .08*d))
    else:
        batch.box((.28*w, 0, .43*d), (.09*w, .24*h, .14*d))
        for i in range(6):
            batch.box((0, (.26 + i*.024)*h, .39*d), (.68*w, .014*h, .04*d), .002)


def handheld(batch: Batch, w: float, h: float, d: float) -> None:
    batch.box((0, -.06*h, .12*d), (w, .88*h, .76*d))
    batch.pipe((-.33*w, 0, -.37*d), .05*w, .26*d, "z")
    for i in range(6):
        batch.box((0, .41*h, (.1 + .05*i)*d), (.72*w, .06*h, .022*d), .001)
    for x in (-.24*w, .24*w):
        batch.pipe((x, .44*h, -.08*d), .11*w, .12*h, "y")


def small(batch: Batch, key: str, w: float, h: float, d: float) -> None:
    if "HERB" in key:
        batch.pipe((0, -.32*h, 0), .25*w, .36*h, "y")
        for i in range(9):
            batch.box((0, (.04*i-.08)*h, 0), (w*(1-i*.074), .08*h, .19*d), .004, i*1.21)
    elif key.startswith("DOC") or "BOOK" in key or "CARD" in key:
        for i in range(3):
            batch.box((0, (i-1)*h/3, 0), (w, .31*h, d), .002, .016*i)
        batch.box((-.35*w, .52*h, 0), (.06*w, .09*h, d), .001)
    else:
        batch.box((0, -.05*h, 0), (w, .9*h, d))
        batch.box((0, .4*h, 0), (.98*w, .2*h, .98*d))
        for x in (-.31*w, .31*w):
            batch.box((x, 0, 0), (.07*w, h, d), .002)
        if key == "LOOT_SAFE_R03":
            batch.pipe((0, .6*h, 0), .12*h, .76*w, "x")


def shape(batch: Batch, key: str, size: list[float]) -> str:
    w, h, d = size
    if any(tag in key for tag in ("DESK", "TABLE", "PROP_RECEPTION")) and key.startswith("PROP"):
        desk(batch, w, h, d)
        return "DarkWood" if "R05" not in key else "FrostMetal"
    if key.startswith("DRAWER") or "STORAGE" in key:
        batch.box((0, 0, -.07*d), (w, h, .86*d))
        batch.box((0, 0, .38*d), (.95*w, .86*h, .08*d))
        batch.box((0, .03*h, .46*d), (.41*w, .11*h, .08*d))
        return "RustedSteel"
    if any(tag in key for tag in ("CABINET", "FUSEBOX", "PROP_SAFE")):
        cabinet(batch, w, h, d, "SAFE" in key)
        return "FrostMetal" if "FUSEBOX" in key else "RustedSteel"
    if "WALKIE" in key:
        handheld(batch, w, h, d)
        return "RustedSteel"
    small(batch, key, w, h, d)
    return "TrimIndustrial" if "LOOT" in key and "HERB" not in key and "CARD" not in key else key


def fit(obj: bpy.types.Object, size: list[float]) -> None:
    mesh = obj.data
    coords = np.array([v.co[:] for v in mesh.vertices])
    lo, hi = coords.min(axis=0), coords.max(axis=0)
    target = np.asarray(to_blender_size(*size))
    centered = (coords - (hi + lo) / 2) * target / (hi - lo)
    mesh.vertices.foreach_set("co", centered.astype(np.float32).ravel())
    mesh.update()


def props(data: Blueprint) -> list[bpy.types.Object]:
    result = []
    materials = {name: pbr(name) for name in ("DarkWood", "RustedSteel", "TrimIndustrial", "FrostMetal")}
    for prop in data["props"]:
        batch = Batch(.01)
        key = prop["id"]
        west = key in ("PROP_FUSEBOX_R05", "PROP_GUN_CABINET_R01", "DRAWER_DA_R05")
        size = prop["size"]
        style = shape(batch, key, size[::-1] if west else size)
        if west:
            from mathutils import Matrix
            from math import pi
            batch.mesh.transform(Matrix.Rotation(-pi / 2, 4, "Z"))
        if style not in materials:
            color = bytes.fromhex(prop["color"][1:])
            materials[style] = surface(style, (*[(c / 255)**2.2 for c in color], 1))
        obj = batch.finish(key, materials[style], .63)
        fit(obj, prop["size"])
        result.append(obj)
    return result


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    RAW.mkdir(exist_ok=True)
    props(load_blueprint())
    bpy.ops.export_scene.gltf(filepath=str(RAW / "props-pack.glb"), export_format="GLB",
                              export_apply=True, export_yup=True, export_lights=False, export_cameras=False)
