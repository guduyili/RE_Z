"""Deterministic periodic textures, with optional MAT_Name_Channel.png overrides."""
from __future__ import annotations

import bpy
import numpy as np
from blueprint import RAW
from numpy.typing import NDArray

Field = NDArray[np.float64]
Pattern = tuple[Field, Field, Field]
RGB = tuple[int, int, int]

N = 512
V, U = np.mgrid[0:N, 0:N] / N
TAU = 2 * np.pi
METALS = {"RustedSteel": .56, "FrostMetal": .43, "TrimIndustrial": .68}
NAMES = ("TileWall", "WetConcrete", "SafeRoomFloor", "RustedSteel", "FrostMetal", "DarkWood", "TrimIndustrial")


def noise(n: int) -> Field:
    grid = np.random.default_rng(n).random((n, n))
    x, y = U * n, V * n
    i, j = x.astype(int), y.astype(int)
    a, b = x - i, y - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    left = grid[j, i] * (1 - b) + grid[(j + 1) % n, i] * b
    right = grid[j, (i + 1) % n] * (1 - b) + grid[(j + 1) % n, (i + 1) % n] * b
    return np.asarray(left * (1 - a) + right * a, dtype=np.float64)


CLOUD = .55 * noise(5) + .28 * noise(12) + .17 * noise(32)
GRAIN = noise(145) - .5
BRUSH = np.sin(TAU * (V * 191 + .3 * CLOUD))


def mix(a: RGB, b: RGB, t: Field) -> Field:
    return np.asarray(np.array(a) + (np.array(b) - a) * t.clip(0, 1)[..., None], dtype=np.float64)


def seam(t: Field, scale: float) -> Field:
    return (1.4 - abs((t + .5) % 1 - .5) * scale).clip(0, 1)


def stone(name: str) -> Pattern:
    if name == "WetConcrete":
        wet = ((CLOUD + .03 * GRAIN - .53) * 33).clip(0, 1)
        rgb = mix((114, 124, 125), (36, 54, 64), wet)
        rgb += ((CLOUD - .5) * 55 + GRAIN * 28)[..., None]
        return rgb, .88 - .74 * wet, (1 - wet) * (.32 * GRAIN + CLOUD)
    grout = np.maximum(seam(U * 8, 24), seam(V * 8, 24))
    stains = ((.24 + .11 * noise(28) - V) * 6).clip(0, 1) * np.minimum(1, V * 80)
    rgb = mix((147, 171, 174), (41, 56, 52), grout + stains * CLOUD * 1.6)
    return rgb + (GRAIN * 8)[..., None], .26 + .61 * grout + stains * .1, .06 * GRAIN - grout * 1.2


def wood(name: str) -> Pattern:
    grain = np.sin(TAU * (V * 71 + 2.8 * CLOUD + .05 * GRAIN))
    boards = np.floor(V * 9)
    joints = np.maximum(seam(V * 9, 36), seam(U * 2 + boards * .371, 120))
    shade = CLOUD + .14 * grain + .08 * GRAIN - .8 * joints
    rgb = mix((70, 32, 17), (193, 137, 80), shade)
    return rgb * (1 if name == "SafeRoomFloor" else .61), .65 + .12 * shade, grain * .08 - joints * .6


def metal(name: str) -> Pattern:
    if name == "TrimIndustrial":
        band = (V > .31) & (V < .69)
        stripe = ((U * 6 + V * 4) % 1 < .5) & band
        rgb = mix((109, 120, 125), (25, 28, 27), band.astype(float))
        rgb[stripe] = (223, 160, 42)
        return rgb + (GRAIN * 20)[..., None], .3 + .34 * CLOUD, BRUSH * .08 + GRAIN * .14 + .2 * band
    if name == "FrostMetal":
        facets = np.minimum.reduce([abs(np.sin(TAU * (x * U + y * V + CLOUD * 2)))
                                    for x, y in ((18, 0), (9, 16), (-9, 16))])
        ice = ((CLOUD - .35) * 3 + .36 * np.exp(-facets * 9) + GRAIN * .23).clip(0, 1)
        return mix((58, 85, 99), (205, 235, 246), ice), .28 + .6 * ice, ice * .9
    rust = ((CLOUD + GRAIN * .15 - .565) * 15).clip(0, 1)
    rgb = mix((108, 120, 125), (111, 47, 22), rust)
    return rgb + (BRUSH * 9 + GRAIN * 30)[..., None], .33 + .56 * rust, .08 * BRUSH + rust * .45


def channels(name: str) -> dict[str, Field]:
    pattern = stone if name in NAMES[:2] else wood if name in ("SafeRoomFloor", "DarkWood") else metal
    color, rough, height = pattern(name)
    dx, dy = [np.roll(height, 1, axis=i) - np.roll(height, -1, axis=i) for i in (1, 0)]
    normal = np.stack((dx, dy, np.ones_like(dx)), axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    return {"BaseColor": color / 255, "Roughness": rough[..., None], "Normal": normal * .5 + .5}


def texture(key: str, pixels: Field, data: bool) -> bpy.types.Image:
    source = RAW / "textures" / f"{key}.png"
    if source.exists():
        image = bpy.data.images.load(str(source))
        image.colorspace_settings.name = "Non-Color" if data else "sRGB"
        if max(image.size) > 1024:
            image.scale(1024, 1024)
    else:
        image = bpy.data.images.new(key, width=N, height=N, alpha=False, is_data=data)
        image.colorspace_settings.name = "Non-Color" if data else "sRGB"
        rgba = np.ones((N, N, 4), dtype=np.float32)
        rgba[:, :, :3] = pixels.clip(0, 1)
        image.pixels.foreach_set(rgba.ravel())
        image.update()
    image.pack()
    return image


def surface(name: str, color: tuple[float, ...] = (.5, .5, .5, 1), metallic: float = 0) -> bpy.types.Material:
    material = bpy.data.materials.new("MAT_" + name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = color
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Specular IOR Level"].default_value = .44
    shader.inputs["Coat Weight"].default_value = .14 if name == "TileWall" else 0
    shader.inputs["Alpha"].default_value = color[3]
    return material


def pbr(name: str) -> bpy.types.Material:
    material = surface(name, metallic=METALS.get(name, 0))
    tree = material.node_tree
    shader = tree.nodes.get("Principled BSDF")
    for channel, pixels in channels(name).items():
        node = tree.nodes.new("ShaderNodeTexImage")
        node.image = texture(f"MAT_{name}_{channel}", pixels, channel != "BaseColor")
        if channel == "Normal":
            converter = tree.nodes.new("ShaderNodeNormalMap")
            tree.links.new(node.outputs["Color"], converter.inputs["Color"])
            tree.links.new(converter.outputs["Normal"], shader.inputs["Normal"])
        else:
            target = "Base Color" if channel == "BaseColor" else channel
            tree.links.new(node.outputs["Color"], shader.inputs[target])
    return material
