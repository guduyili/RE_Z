"""Build single-SkinnedMesh Mixamo-compatible characters with baked PBR textures and multi-clip Actions."""
from __future__ import annotations

import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blueprint import RAW

ATLAS_SIZE = 256
FPS = 24


def _swatch_uv(col: int, row: int) -> tuple[float, float, float, float]:
    pad = 0.015
    u0, u1 = col * 0.25 + pad, (col + 1) * 0.25 - pad
    v0, v1 = row * 0.5 + pad, (row + 1) * 0.5 - pad
    return u0, v0, u1, v1


def _fill_swatch(
    color: np.ndarray,
    rough: np.ndarray,
    normal: np.ndarray,
    col: int,
    row: int,
    base_rgb: tuple[float, float, float],
    rough_val: float,
    grain_amp: float = 0.05,
    stripe: tuple[float, float, float] | None = None,
    blood_amp: float = 0.0,
    seed: int = 1,
) -> None:
    cw, ch = ATLAS_SIZE // 4, ATLAS_SIZE // 2
    x0, x1 = col * cw, (col + 1) * cw
    y0, y1 = row * ch, (row + 1) * ch
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:ch, 0:cw] / float(cw)
    coarse = rng.random((16, 16))
    xi = (xx * 15).astype(int) % 16
    yi = (yy * 15).astype(int) % 16
    blotch = coarse[yi, xi]
    fine = rng.random((ch, cw)) - 0.5
    weave = 0.5 * (np.sin(xx * 90.0) * np.sin(yy * 90.0))

    rgb = np.empty((ch, cw, 3), dtype=np.float32)
    for c in range(3):
        rgb[:, :, c] = base_rgb[c] + grain_amp * (fine + 0.4 * (blotch - 0.5)) + 0.015 * weave
    if stripe is not None:
        mask = (yy > 0.35) & (yy < 0.65)
        for c in range(3):
            rgb[:, :, c] = np.where(mask, stripe[c], rgb[:, :, c])
    if blood_amp > 0.0:
        stain = np.clip((blotch + 0.35 * fine - (0.72 - blood_amp * 0.28)) * 5.0, 0.0, 1.0)
        blood = np.array([0.24, 0.035, 0.03], dtype=np.float32)
        rgb = rgb * (1.0 - stain[..., None]) + blood * stain[..., None]
        rough_patch = np.clip(rough_val - 0.35 * stain + 0.06 * fine, 0.15, 0.98)
    else:
        rough_patch = np.clip(rough_val + 0.08 * fine + 0.04 * (blotch - 0.5), 0.18, 0.98)

    h = 0.05 * weave + 0.08 * fine
    dx = np.roll(h, 1, axis=1) - np.roll(h, -1, axis=1)
    dy = np.roll(h, 1, axis=0) - np.roll(h, -1, axis=0)
    n = np.stack((dx, dy, np.ones_like(dx)), axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)

    color[y0:y1, x0:x1] = np.clip(rgb, 0.0, 1.0)
    rough[y0:y1, x0:x1] = rough_patch[..., None]
    normal[y0:y1, x0:x1] = n * 0.5 + 0.5


def _pack_image(name: str, pixels: np.ndarray, is_data: bool) -> bpy.types.Image:
    image = bpy.data.images.new(name, width=ATLAS_SIZE, height=ATLAS_SIZE, alpha=False, is_data=is_data)
    image.colorspace_settings.name = "Non-Color" if is_data else "sRGB"
    rgba = np.ones((ATLAS_SIZE, ATLAS_SIZE, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(pixels, 0.0, 1.0)
    image.pixels.foreach_set(rgba.ravel())
    image.update()
    image.pack()
    return image


def build_character_material(variant: str) -> bpy.types.Material:
    color = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float32)
    rough = np.full((ATLAS_SIZE, ATLAS_SIZE, 3), 0.82, dtype=np.float32)
    normal = np.full((ATLAS_SIZE, ATLAS_SIZE, 3), 0.5, dtype=np.float32)
    normal[:, :, 2] = 1.0

    if variant == "player-chenyu":
        _fill_swatch(color, rough, normal, 0, 0, (0.14, 0.22, 0.29), 0.84, 0.04, seed=11)  # Workwear shell
        _fill_swatch(color, rough, normal, 1, 0, (0.10, 0.14, 0.17), 0.88, 0.04, seed=12)  # Dark work pants
        _fill_swatch(color, rough, normal, 2, 0, (0.48, 0.37, 0.31), 0.78, 0.03, seed=13)  # Skin/neck
        _fill_swatch(color, rough, normal, 3, 0, (0.09, 0.11, 0.12), 0.76, 0.04, seed=14)  # Boots/gloves/belt
        _fill_swatch(color, rough, normal, 0, 1, (0.36, 0.29, 0.21), 0.86, 0.05, seed=15)  # Tool backpack
        _fill_swatch(color, rough, normal, 1, 1, (0.76, 0.82, 0.72), 0.36, 0.02, seed=16)  # Reflective stripe
        _fill_swatch(color, rough, normal, 2, 1, (0.17, 0.26, 0.33), 0.82, 0.04, seed=17)  # Hood
        _fill_swatch(color, rough, normal, 3, 1, (0.55, 0.52, 0.44), 0.34, 0.03, seed=18)  # Metal clasps
    elif variant == "zombie-supervisor":
        _fill_swatch(color, rough, normal, 0, 0, (0.11, 0.12, 0.14), 0.84, 0.04, blood_amp=0.45, seed=21)  # Dark suit
        _fill_swatch(color, rough, normal, 1, 0, (0.09, 0.10, 0.12), 0.88, 0.04, blood_amp=0.25, seed=22)  # Suit pants
        _fill_swatch(color, rough, normal, 2, 0, (0.41, 0.45, 0.36), 0.72, 0.06, blood_amp=0.45, seed=23)  # Pale flesh
        _fill_swatch(color, rough, normal, 3, 0, (0.08, 0.08, 0.09), 0.65, 0.03, seed=24)  # Dress shoes
        _fill_swatch(color, rough, normal, 0, 1, (0.64, 0.66, 0.63), 0.80, 0.04, blood_amp=0.55, seed=25)  # Shirt
        _fill_swatch(color, rough, normal, 1, 1, (0.82, 0.12, 0.14), 0.35, 0.02, seed=26)  # Red badge
        _fill_swatch(color, rough, normal, 2, 1, (0.15, 0.14, 0.13), 0.88, 0.04, seed=27)  # Hair
        _fill_swatch(color, rough, normal, 3, 1, (0.28, 0.12, 0.14), 0.68, 0.03, seed=28)  # Tie
    else:
        _fill_swatch(color, rough, normal, 0, 0, (0.31, 0.41, 0.44), 0.84, 0.05, blood_amp=0.65, seed=31)  # Lab coat
        _fill_swatch(color, rough, normal, 1, 0, (0.16, 0.21, 0.22), 0.88, 0.04, blood_amp=0.35, seed=32)  # Work pants
        _fill_swatch(color, rough, normal, 2, 0, (0.45, 0.49, 0.39), 0.74, 0.06, blood_amp=0.55, seed=33)  # Infected skin
        _fill_swatch(color, rough, normal, 3, 0, (0.10, 0.11, 0.10), 0.78, 0.04, seed=34)  # Rubber boots
        _fill_swatch(color, rough, normal, 0, 1, (0.20, 0.27, 0.29), 0.86, 0.05, blood_amp=0.75, seed=35)  # Stained chest
        _fill_swatch(color, rough, normal, 1, 1, (0.36, 0.07, 0.07), 0.58, 0.05, seed=36)  # Dried blood patch
        _fill_swatch(color, rough, normal, 2, 1, (0.19, 0.18, 0.17), 0.90, 0.05, seed=37)  # Hair
        _fill_swatch(color, rough, normal, 3, 1, (0.45, 0.48, 0.46), 0.38, 0.03, seed=38)  # Metal clip

    mat = bpy.data.materials.new(f"MAT_{variant}")
    if mat.node_tree is None:
        mat.use_nodes = True
    tree = mat.node_tree
    bsdf = tree.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = 0.06
    bsdf.inputs["Specular IOR Level"].default_value = 0.42

    for channel, arr, is_data in (
        ("Base Color", color, False),
        ("Roughness", rough, True),
    ):
        tex = tree.nodes.new("ShaderNodeTexImage")
        tex.image = _pack_image(f"TEX_{variant}_{channel.replace(' ', '')}", arr, is_data)
        tree.links.new(tex.outputs["Color"], bsdf.inputs[channel])
    return mat


class CharacterMeshBuilder:
    def __init__(self) -> None:
        self.bm = bmesh.new()
        self.uv_layer = self.bm.loops.layers.uv.new("UVMap")
        self.bone_layer = self.bm.verts.layers.int.new("bone_idx")
        self.bone_names: list[str] = []
        self.bone_to_idx: dict[str, int] = {}

    def _bone_index(self, bone: str) -> int:
        idx = self.bone_to_idx.get(bone)
        if idx is None:
            idx = len(self.bone_names)
            self.bone_names.append(bone)
            self.bone_to_idx[bone] = idx
        return idx

    def _assign(self, verts: list[bmesh.types.BMVert], faces: list[bmesh.types.BMFace], swatch: tuple[int, int], bone: str) -> None:
        u0, v0, u1, v1 = _swatch_uv(*swatch)
        b_idx = self._bone_index(bone)
        for v in verts:
            if v.is_valid:
                v[self.bone_layer] = b_idx
        for face in faces:
            if not face.is_valid:
                continue
            face.smooth = True
            n = len(face.loops)
            for idx, loop in enumerate(face.loops):
                ang = (idx / max(n, 1)) * math.tau
                u = u0 + (u1 - u0) * (0.5 + 0.42 * math.cos(ang))
                v = v0 + (v1 - v0) * (0.5 + 0.42 * math.sin(ang))
                loop[self.uv_layer].uv = (u, v)

    def add_box(
        self,
        center: tuple[float, float, float],
        size: tuple[float, float, float],
        swatch: tuple[int, int],
        bone: str,
        bevel: float = 0.0,
        rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> None:
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = list(ret["verts"])
        mat = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1.0))
        bmesh.ops.transform(self.bm, matrix=mat, verts=verts)
        if bevel >= 0.02:
            edges = list({e for v in verts for e in v.link_edges})
            bev = bmesh.ops.bevel(self.bm, geom=edges, offset=min(bevel, min(size) * 0.35), segments=1, affect="EDGES", clamp_overlap=True)
            verts = [v for v in {*(v for v in verts if v.is_valid), *bev["verts"]} if v.is_valid]
        faces = list({f for v in verts if v.is_valid for f in v.link_faces})
        self._assign(verts, faces, swatch, bone)

    def add_limb(
        self,
        start: tuple[float, float, float],
        end: tuple[float, float, float],
        r_start: float,
        r_end: float,
        swatch: tuple[int, int],
        bone: str,
        segs: int = 8,
        scale_xy: tuple[float, float] = (1.0, 1.0),
    ) -> None:
        p0, p1 = Vector(start), Vector(end)
        vec = p1 - p0
        length = vec.length
        if length < 1e-4:
            return
        ret = bmesh.ops.create_cone(
            self.bm, cap_ends=True, cap_tris=False, segments=min(segs, 8), radius1=r_start, radius2=r_end, depth=length,
        )
        verts = list(ret["verts"])
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(vec.normalized())
        mat = Matrix.Translation((p0 + p1) * 0.5) @ quat.to_matrix().to_4x4() @ Matrix.Diagonal((scale_xy[0], scale_xy[1], 1.0, 1.0))
        bmesh.ops.transform(self.bm, matrix=mat, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._assign(verts, faces, swatch, bone)

    def add_sphere(
        self,
        center: tuple[float, float, float],
        scale: tuple[float, float, float],
        swatch: tuple[int, int],
        bone: str,
    ) -> None:
        ret = bmesh.ops.create_uvsphere(self.bm, u_segments=8, v_segments=6, radius=1.0)
        verts = list(ret["verts"])
        mat = Matrix.Translation(center) @ Matrix.Diagonal((*scale, 1.0))
        bmesh.ops.transform(self.bm, matrix=mat, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._assign(verts, faces, swatch, bone)

    def finish(self, name: str, material: bpy.types.Material) -> bpy.types.Object:
        self.bm.verts.ensure_lookup_table()
        # Shift feet so lowest vertex rests precisely at Z = 0.0
        min_z = min(v.co.z for v in self.bm.verts)
        if abs(min_z) > 1e-6:
            bmesh.ops.translate(self.bm, vec=(0.0, 0.0, -min_z), verts=list(self.bm.verts))

        vert_bones = [self.bone_names[v[self.bone_layer]] for v in self.bm.verts]
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)

        groups: dict[str, bpy.types.VertexGroup] = {}
        for v_idx, bone_name in enumerate(vert_bones):
            vg = groups.get(bone_name)
            if vg is None:
                vg = obj.vertex_groups.new(name=bone_name)
                groups[bone_name] = vg
            vg.add([v_idx], 1.0, "REPLACE")
        return obj


def build_character_geometry(variant: str, material: bpy.types.Material) -> bpy.types.Object:
    b = CharacterMeshBuilder()
    is_player = variant == "player-chenyu"
    is_boss = variant == "zombie-supervisor"
    # Front axis in Blender: player faces +Y (-Z in Three.js), zombies face -Y (+Z in Three.js)
    fy = 1.0 if is_player else -1.0
    # Left side X: player left is -X, right is +X; zombies left is +X, right is -X
    lx = -1.0 if is_player else 1.0
    bulk = 1.08 if is_boss else 1.0

    # Pelvis / hips (around Z = 0.83)
    b.add_limb((0, 0, 0.77), (0, 0, 0.99), 0.16 * bulk, 0.175 * bulk, (1, 0), "mixamorigHips", segs=12, scale_xy=(1.22, 0.82))
    b.add_box((0, 0, 0.89), (0.39 * bulk, 0.26 * bulk, 0.055), (3, 0), "mixamorigHips", bevel=0.008)  # Belt
    b.add_box((0, fy * 0.135 * bulk, 0.89), (0.06, 0.025, 0.048), (3, 1), "mixamorigHips", bevel=0.004)  # Buckle

    # Torso / jacket (attached to Spine1 at Z = 1.12)
    b.add_limb((0, 0, 0.96), (0, 0, 1.43), 0.18 * bulk, 0.21 * bulk, (0, 0), "mixamorigSpine1", segs=12, scale_xy=(1.22, 0.78))
    b.add_box((0, 0, 1.37), (0.46 * bulk, 0.24 * bulk, 0.13), (0, 0), "mixamorigSpine1", bevel=0.025)  # Shoulders
    b.add_limb((0, 0, 1.42), (0, 0, 1.52), 0.085, 0.068, (2, 0), "mixamorigSpine1", segs=10)  # Neck

    if is_player:
        # Insulated winter collar, reflective stripes, tool backpack, waist walkie
        b.add_limb((0, -0.02, 1.43), (0, -0.04, 1.56), 0.145, 0.155, (2, 1), "mixamorigSpine1", segs=10)  # Collar/hood base
        for sx in (-1.0, 1.0):
            b.add_box((sx * 0.22, 0.0, 1.41), (0.09, 0.25, 0.026), (1, 1), "mixamorigSpine1", bevel=0.004)  # Reflective
            b.add_box((sx * 0.13, -0.15, 1.18), (0.045, 0.045, 0.44), (3, 0), "mixamorigSpine1", bevel=0.005)  # Straps
            b.add_box((sx * 0.12, -0.27, 1.12), (0.05, 0.025, 0.05), (3, 1), "mixamorigSpine1", bevel=0.004)  # Clasps
        b.add_box((0.0, -0.205, 1.14), (0.34, 0.15, 0.39), (0, 1), "mixamorigSpine1", bevel=0.02)  # Backpack
        b.add_box((0.0, -0.22, 1.30), (0.35, 0.17, 0.10), (0, 1), "mixamorigSpine1", bevel=0.015)  # Top flap
        b.add_box((0.0, -0.29, 1.05), (0.18, 0.055, 0.14), (0, 1), "mixamorigSpine1", bevel=0.01)  # Front pouch
        b.add_box((-0.23, -0.11, 0.94), (0.075, 0.075, 0.15), (3, 0), "mixamorigHips", bevel=0.008)  # Waist radio
        b.add_limb((-0.24, -0.12, 1.01), (-0.24, -0.12, 1.12), 0.007, 0.005, (3, 1), "mixamorigHips", segs=6)  # Antenna
    elif is_boss:
        # Shirt front, tie, and red ID badge on chest
        b.add_box((0.0, fy * 0.148 * bulk, 1.24), (0.14, 0.025, 0.34), (0, 1), "mixamorigSpine1", bevel=0.004)
        b.add_box((0.0, fy * 0.164 * bulk, 1.21), (0.042, 0.022, 0.29), (3, 1), "mixamorigSpine1", bevel=0.003)
        b.add_box((0.12, fy * 0.156 * bulk, 1.28), (0.095, 0.022, 0.068), (1, 1), "mixamorigSpine1", bevel=0.004)
    else:
        # Lab coat hem & bloodied chest patch
        b.add_box((0.0, fy * 0.145, 1.21), (0.18, 0.025, 0.26), (1, 1), "mixamorigSpine1", bevel=0.005)
        b.add_limb((0, 0, 0.68), (0, 0, 0.94), 0.21, 0.185, (0, 0), "mixamorigHips", segs=10, scale_xy=(1.2, 0.84))

    # Head (bone at Z = 1.56)
    b.add_sphere((0, 0, 1.62), (0.112, 0.124, 0.132), (2, 0), "mixamorigHead")
    b.add_box((0, fy * 0.072, 1.56), (0.13, 0.10, 0.085), (2, 0), "mixamorigHead", bevel=0.02)  # Jaw
    if is_player:
        # Winter hood wrapping back & top of head
        b.add_sphere((0, -0.02, 1.63), (0.132, 0.142, 0.148), (2, 1), "mixamorigHead")
    else:
        b.add_sphere((0, -fy * 0.015, 1.69), (0.118, 0.128, 0.085), (2, 1), "mixamorigHead")  # Hair cap
        for ex in (-0.042, 0.042):
            b.add_box((ex, fy * 0.116, 1.635), (0.028, 0.016, 0.018), (3, 0), "mixamorigHead", bevel=0.003)  # Sunken eyes

    # Arms (LeftArm / RightArm at Z = 1.40)
    for side, sx in (("Left", lx), ("Right", -lx)):
        ax = sx * 0.255 * bulk
        b.add_limb((ax, 0, 1.41), (ax, 0, 1.15), 0.072 * bulk, 0.058 * bulk, (0, 0), f"mixamorig{side}Arm", segs=8)
        b.add_limb((ax, 0, 1.15), (ax, 0, 0.92), 0.056 * bulk, 0.046 * bulk, (0, 0), f"mixamorig{side}Arm", segs=8)
        hand_bone = "mixamorigRightHand" if (is_player and side == "Right") else f"mixamorig{side}Arm"
        hand_swatch = (3, 0) if is_player else (2, 0)
        b.add_box((ax, 0, 0.875), (0.078, 0.088, 0.115), hand_swatch, hand_bone, bevel=0.014)

    # Legs & Shins & Boots (LeftLeg / RightLeg at Z = 0.80, Shin at Z = 0.44, Sole at Z = 0.0)
    for side, sx in (("Left", lx), ("Right", -lx)):
        leg_x = sx * 0.125 * bulk
        b.add_limb((leg_x, 0, 0.81), (leg_x, 0, 0.44), 0.092 * bulk, 0.072 * bulk, (1, 0), f"mixamorig{side}Leg", segs=10)
        b.add_limb((leg_x, 0, 0.45), (leg_x, 0, 0.10), 0.070 * bulk, 0.058 * bulk, (1, 0), f"mixamorig{side}Shin", segs=10)
        b.add_box((leg_x, fy * 0.038, 0.055), (0.118, 0.245, 0.110), (3, 0), f"mixamorig{side}Shin", bevel=0.016)

    return b.finish(f"{variant}_Mesh", material)


def build_armature(variant: str) -> bpy.types.Object:
    is_player = variant == "player-chenyu"
    lx = -1.0 if is_player else 1.0
    arm_data = bpy.data.armatures.new(f"{variant}_Armature")
    arm_obj = bpy.data.objects.new(f"{variant}_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name: str, head: tuple[float, float, float], tail: tuple[float, float, float], parent: str | None = None) -> None:
        bone = eb.new(name)
        bone.head = Vector(head)
        bone.tail = Vector(tail)
        bone.roll = 0.0
        bone.use_connect = False
        if parent is not None:
            bone.parent = eb[parent]

    # Keep all bones oriented along +Z (roll=0) so every bone's local axes match Three.js world axes
    # (+X right, +Y up, +Z back/+Z). This ensures zombieRig.ts leg hitboxes at offset [0, -0.27, 0]
    # land at y = 0.53m (mid-thigh/knee) instead of inverting upward into the torso.
    add_bone("mixamorigHips", (0.0, 0.0, 0.83), (0.0, 0.0, 0.98))
    add_bone("mixamorigSpine1", (0.0, 0.0, 1.12), (0.0, 0.0, 1.38), "mixamorigHips")
    add_bone("mixamorigHead", (0.0, 0.0, 1.56), (0.0, 0.0, 1.76), "mixamorigSpine1")
    add_bone("mixamorigLeftArm", (lx * 0.255, 0.0, 1.40), (lx * 0.255, 0.0, 1.52), "mixamorigSpine1")
    add_bone("mixamorigRightArm", (-lx * 0.255, 0.0, 1.40), (-lx * 0.255, 0.0, 1.52), "mixamorigSpine1")
    if is_player:
        # Pointing straight +Z with roll=0 gives identity orientation in Three.js (+Z world = +Z local, muzzle along -Z)
        add_bone("mixamorigRightHand", (0.255, 0.0, 0.88), (0.255, 0.0, 1.00), "mixamorigSpine1")
    add_bone("mixamorigLeftLeg", (lx * 0.125, 0.0, 0.80), (lx * 0.125, 0.0, 0.92), "mixamorigHips")
    add_bone("mixamorigLeftShin", (lx * 0.125, 0.0, 0.44), (lx * 0.125, 0.0, 0.56), "mixamorigLeftLeg")
    add_bone("mixamorigRightLeg", (-lx * 0.125, 0.0, 0.80), (-lx * 0.125, 0.0, 0.92), "mixamorigHips")
    add_bone("mixamorigRightShin", (-lx * 0.125, 0.0, 0.44), (-lx * 0.125, 0.0, 0.56), "mixamorigRightLeg")

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def _reset_pose(arm_obj: bpy.types.Object) -> None:
    for pbone in arm_obj.pose.bones:
        pbone.rotation_mode = "QUATERNION"
        pbone.location = (0.0, 0.0, 0.0)
        pbone.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pbone.scale = (1.0, 1.0, 1.0)


def _record_action(
    arm_obj: bpy.types.Object,
    name: str,
    keyframes: list[tuple[int, dict[str, tuple[tuple[float, float, float] | None, tuple[float, float, float] | None]]]],
) -> None:
    """Create a named Action, keyframe all specified pose bones, and push onto a muted NLA track."""
    anim = arm_obj.animation_data_create()
    action = bpy.data.actions.new(name=name)
    action.use_fake_user = True
    anim.action = action
    if hasattr(anim, "action_slot") and action.slots:
        anim.action_slot = action.slots[0]

    for frame, pose_map in keyframes:
        _reset_pose(arm_obj)
        for bone_name, (loc, rot_xyz) in pose_map.items():
            pbone = arm_obj.pose.bones[bone_name]
            if loc is not None:
                pbone.location = Vector(loc)
            if rot_xyz is not None:
                pbone.rotation_quaternion = Euler(rot_xyz, "XYZ").to_quaternion()
        for pbone in arm_obj.pose.bones:
            pbone.keyframe_insert(data_path="location", frame=frame)
            pbone.keyframe_insert(data_path="rotation_quaternion", frame=frame)

    track = anim.nla_tracks.new()
    track.name = name
    start = keyframes[0][0]
    strip = track.strips.new(name, start, action)
    if hasattr(strip, "action_slot") and action.slots:
        strip.action_slot = action.slots[0]
    track.mute = True
    anim.action = None
    _reset_pose(arm_obj)


def _add_zombie_animations(arm_obj: bpy.types.Object) -> None:
    # All bones share identical upright axes (+X = world +X, +Y = world +Z up, +Z = world -Y zombie forward):
    # - For upper-body bones above pivot (Hips/Spine1/Head): +rx tilts forward toward zombie front (-Y Blender / +Z Three.js).
    # - For downward-hanging limb meshes (Arms/Legs/Shins): -rx swings limb forward toward zombie front (+Z Three.js).
    _record_action(arm_obj, "Idle", [
        (0, {"mixamorigHips": ((0, 0, 0), (0.06, 0, 0)), "mixamorigSpine1": (None, (0.08, 0, 0.03)),
             "mixamorigHead": (None, (0.10, 0, -0.05)), "mixamorigLeftArm": (None, (-0.18, 0, 0)),
             "mixamorigRightArm": (None, (-0.14, 0, 0))}),
        (20, {"mixamorigHips": ((0, 0.02, 0), (0.09, 0, 0)), "mixamorigSpine1": (None, (0.11, 0, -0.04)),
              "mixamorigHead": (None, (0.05, 0, 0.06)), "mixamorigLeftArm": (None, (-0.24, 0, 0)),
              "mixamorigRightArm": (None, (-0.20, 0, 0))}),
        (40, {"mixamorigHips": ((0, 0, 0), (0.06, 0, 0)), "mixamorigSpine1": (None, (0.08, 0, 0.03)),
              "mixamorigHead": (None, (0.10, 0, -0.05)), "mixamorigLeftArm": (None, (-0.18, 0, 0)),
              "mixamorigRightArm": (None, (-0.14, 0, 0))}),
    ])

    prone = {
        "mixamorigHips": ((0, -0.66, 0), (1.46, 0, 0)),
        "mixamorigSpine1": (None, (0.08, 0, -0.08)),
        "mixamorigHead": (None, (0.12, 0, 0.14)),
        "mixamorigLeftArm": (None, (-0.42, 0, 0.18)),
        "mixamorigRightArm": (None, (-0.30, 0, -0.22)),
        "mixamorigLeftLeg": (None, (0.15, 0, 0)),
        "mixamorigRightLeg": (None, (0.08, 0, 0)),
    }
    _record_action(arm_obj, "PlayDead", [(0, prone), (24, prone)])

    standing = {
        "mixamorigHips": ((0, 0.0, 0), (0.08, 0, 0)),
        "mixamorigSpine1": (None, (0.06, 0, 0)),
        "mixamorigHead": (None, (0.08, 0, 0)),
        "mixamorigLeftArm": (None, (-0.45, 0, 0)),
        "mixamorigRightArm": (None, (-0.45, 0, 0)),
    }
    _record_action(arm_obj, "Rising", [
        (0, prone),
        (14, {"mixamorigHips": ((0, -0.34, 0), (0.72, 0, 0)), "mixamorigSpine1": (None, (0.28, 0, 0)),
              "mixamorigHead": (None, (-0.12, 0, 0)), "mixamorigLeftArm": (None, (-0.95, 0, 0)),
              "mixamorigRightArm": (None, (-0.85, 0, 0)), "mixamorigLeftLeg": (None, (-0.7, 0, 0)),
              "mixamorigLeftShin": (None, (1.2, 0, 0))}),
        (26, standing),
    ])

    _record_action(arm_obj, "Walk", [
        (0, {"mixamorigHips": ((0, 0.02, 0), (0.14, 0, 0)), "mixamorigSpine1": (None, (0.10, 0, 0.11)),
             "mixamorigHead": (None, (0.05, 0, -0.06)), "mixamorigLeftArm": (None, (-1.18, 0, 0)),
             "mixamorigRightArm": (None, (-1.08, 0, 0)), "mixamorigLeftLeg": (None, (-0.42, 0, 0)),
             "mixamorigLeftShin": (None, (0.28, 0, 0)), "mixamorigRightLeg": (None, (0.34, 0, 0)),
             "mixamorigRightShin": (None, (0.12, 0, 0))}),
        (13, {"mixamorigHips": ((0, -0.02, 0), (0.12, 0, 0)), "mixamorigSpine1": (None, (0.12, 0, -0.11)),
              "mixamorigHead": (None, (0.08, 0, 0.06)), "mixamorigLeftArm": (None, (-1.06, 0, 0)),
              "mixamorigRightArm": (None, (-1.22, 0, 0)), "mixamorigLeftLeg": (None, (0.34, 0, 0)),
              "mixamorigLeftShin": (None, (0.12, 0, 0)), "mixamorigRightLeg": (None, (-0.42, 0, 0)),
              "mixamorigRightShin": (None, (0.28, 0, 0))}),
        (26, {"mixamorigHips": ((0, 0.02, 0), (0.14, 0, 0)), "mixamorigSpine1": (None, (0.10, 0, 0.11)),
              "mixamorigHead": (None, (0.05, 0, -0.06)), "mixamorigLeftArm": (None, (-1.18, 0, 0)),
              "mixamorigRightArm": (None, (-1.08, 0, 0)), "mixamorigLeftLeg": (None, (-0.42, 0, 0)),
              "mixamorigLeftShin": (None, (0.28, 0, 0)), "mixamorigRightLeg": (None, (0.34, 0, 0)),
              "mixamorigRightShin": (None, (0.12, 0, 0))}),
    ])

    _record_action(arm_obj, "HitStagger", [
        (0, standing),
        (5, {"mixamorigHips": ((0, -0.02, 0), (-0.34, 0, 0.12)), "mixamorigSpine1": (None, (-0.28, 0, 0.16)),
             "mixamorigHead": (None, (-0.32, 0, -0.12)), "mixamorigLeftArm": (None, (-0.65, 0, 0.3)),
             "mixamorigRightArm": (None, (-0.55, 0, -0.3))}),
        (12, standing),
    ])

    kneel_pose = {
        "mixamorigHips": ((0, -0.45, 0), (0.28, 0, 0)),
        "mixamorigSpine1": (None, (0.32, 0, 0.06)),
        "mixamorigHead": (None, (0.42, 0, -0.08)),
        "mixamorigLeftArm": (None, (-0.38, 0, 0.14)),
        "mixamorigRightArm": (None, (-0.32, 0, -0.14)),
        "mixamorigLeftLeg": (None, (-1.35, 0, 0)),
        "mixamorigLeftShin": (None, (1.55, 0, 0)),
        "mixamorigRightLeg": (None, (0.35, 0, 0)),
        "mixamorigRightShin": (None, (1.35, 0, 0)),
    }
    _record_action(arm_obj, "Kneel", [(0, kneel_pose), (14, {**kneel_pose, "mixamorigSpine1": (None, (0.38, 0, -0.06))}), (28, kneel_pose)])

    _record_action(arm_obj, "Attack", [
        (0, {"mixamorigHips": ((0, 0, 0), (-0.16, 0, 0)), "mixamorigSpine1": (None, (-0.18, 0, 0)),
             "mixamorigLeftArm": (None, (-0.65, 0, 0.2)), "mixamorigRightArm": (None, (-0.65, 0, -0.2))}),
        (9, {"mixamorigHips": ((0, -0.04, 0), (0.38, 0, 0)), "mixamorigSpine1": (None, (0.28, 0, 0)),
             "mixamorigHead": (None, (-0.12, 0, 0)), "mixamorigLeftArm": (None, (-1.65, 0, -0.12)),
             "mixamorigRightArm": (None, (-1.65, 0, 0.12))}),
        (16, standing),
    ])

    dead_pose = {
        "mixamorigHips": ((0, -0.68, 0), (-1.50, 0, 0)),
        "mixamorigSpine1": (None, (-0.06, 0, 0.05)),
        "mixamorigHead": (None, (0.10, 0, -0.12)),
        "mixamorigLeftArm": (None, (-0.25, 0, 0.45)),
        "mixamorigRightArm": (None, (-0.20, 0, -0.50)),
        "mixamorigLeftLeg": (None, (-0.12, 0, 0.12)),
        "mixamorigRightLeg": (None, (-0.08, 0, -0.10)),
    }
    _record_action(arm_obj, "Death", [
        (0, standing),
        (10, {"mixamorigHips": ((0, -0.35, 0), (-0.82, 0, 0)), "mixamorigSpine1": (None, (-0.18, 0, 0))}),
        (22, dead_pose),
    ])


def _add_player_animations(arm_obj: bpy.types.Object) -> None:
    # For player (facing +Y in Blender / -Z in Three.js), all bones share identical upright axes
    # (+X = world +X, +Y = world +Z up, +Z = world -Y back / +Z Three.js):
    # - Moving RightHand along local (dx, dy_up, dz_back):
    #   To place RightHand at Three.js (0.255, 1.32, -0.38) from rest (0.255, 0.88, 0): local delta = (0, +0.44, -0.38).
    #   Keeping RightHand/Spine1/Hips at zero rotation during AIM gives exact identity orientation in Three.js.
    # - For downward-hanging limb meshes (Arms/Legs/Shins): +rx swings limb forward toward player front (-Z Three.js).
    _record_action(arm_obj, "Idle", [
        (0, {"mixamorigRightArm": (None, (0.22, 0, 0)), "mixamorigRightHand": ((0, 0.04, -0.10), (-0.20, 0, 0)),
             "mixamorigLeftArm": (None, (0.06, 0, 0))}),
        (18, {"mixamorigHips": ((0, 0.015, 0), None), "mixamorigRightArm": (None, (0.26, 0, 0)),
              "mixamorigRightHand": ((0, 0.06, -0.12), (-0.18, 0, 0)), "mixamorigLeftArm": (None, (0.10, 0, 0))}),
        (36, {"mixamorigRightArm": (None, (0.22, 0, 0)), "mixamorigRightHand": ((0, 0.04, -0.10), (-0.20, 0, 0)),
              "mixamorigLeftArm": (None, (0.06, 0, 0))}),
    ])

    _record_action(arm_obj, "Walk", [
        (0, {"mixamorigHips": ((0, 0.02, 0), None), "mixamorigLeftLeg": (None, (0.38, 0, 0)),
             "mixamorigRightLeg": (None, (-0.34, 0, 0)), "mixamorigRightShin": (None, (-0.24, 0, 0)),
             "mixamorigLeftArm": (None, (-0.28, 0, 0)), "mixamorigRightArm": (None, (0.36, 0, 0)),
             "mixamorigRightHand": ((0, 0.14, -0.18), (-0.15, 0, 0))}),
        (12, {"mixamorigHips": ((0, -0.02, 0), None), "mixamorigLeftLeg": (None, (-0.34, 0, 0)),
              "mixamorigLeftShin": (None, (-0.24, 0, 0)), "mixamorigRightLeg": (None, (0.38, 0, 0)),
              "mixamorigLeftArm": (None, (0.32, 0, 0)), "mixamorigRightArm": (None, (0.28, 0, 0)),
              "mixamorigRightHand": ((0, 0.10, -0.15), (-0.18, 0, 0))}),
        (24, {"mixamorigHips": ((0, 0.02, 0), None), "mixamorigLeftLeg": (None, (0.38, 0, 0)),
              "mixamorigRightLeg": (None, (-0.34, 0, 0)), "mixamorigRightShin": (None, (-0.24, 0, 0)),
              "mixamorigLeftArm": (None, (-0.28, 0, 0)), "mixamorigRightArm": (None, (0.36, 0, 0)),
              "mixamorigRightHand": ((0, 0.14, -0.18), (-0.15, 0, 0))}),
    ])

    _record_action(arm_obj, "Sprint", [
        (0, {"mixamorigHips": ((0, 0.03, 0), (-0.12, 0, 0)), "mixamorigSpine1": (None, (-0.08, 0, 0)),
             "mixamorigLeftLeg": (None, (0.68, 0, 0)), "mixamorigRightLeg": (None, (-0.56, 0, 0)),
             "mixamorigRightShin": (None, (-0.48, 0, 0)), "mixamorigLeftArm": (None, (-0.55, 0, 0)),
             "mixamorigRightArm": (None, (0.58, 0, 0)), "mixamorigRightHand": ((0, 0.24, -0.26), (-0.22, 0, 0))}),
        (9, {"mixamorigHips": ((0, -0.03, 0), (-0.12, 0, 0)), "mixamorigSpine1": (None, (-0.08, 0, 0)),
             "mixamorigLeftLeg": (None, (-0.56, 0, 0)), "mixamorigLeftShin": (None, (-0.48, 0, 0)),
             "mixamorigRightLeg": (None, (0.68, 0, 0)), "mixamorigLeftArm": (None, (0.62, 0, 0)),
             "mixamorigRightArm": (None, (0.36, 0, 0)), "mixamorigRightHand": ((0, 0.18, -0.22), (-0.25, 0, 0))}),
        (18, {"mixamorigHips": ((0, 0.03, 0), (-0.12, 0, 0)), "mixamorigSpine1": (None, (-0.08, 0, 0)),
              "mixamorigLeftLeg": (None, (0.68, 0, 0)), "mixamorigRightLeg": (None, (-0.56, 0, 0)),
              "mixamorigRightShin": (None, (-0.48, 0, 0)), "mixamorigLeftArm": (None, (-0.55, 0, 0)),
              "mixamorigRightArm": (None, (0.58, 0, 0)), "mixamorigRightHand": ((0, 0.24, -0.26), (-0.22, 0, 0))}),
    ])

    # AimIdle & AimWalk: keep Hips/Spine1/RightHand at zero rotation so hand world orientation is exact identity (+Z = Three.js +Z, muzzle -Z)
    aim_idle = {
        "mixamorigRightArm": (None, (1.42, 0, 0)),
        "mixamorigLeftArm": (None, (1.10, 0, -0.32)),
        "mixamorigRightHand": ((0.0, 0.44, -0.38), (0.0, 0.0, 0.0)),
    }
    _record_action(arm_obj, "AimIdle", [(0, aim_idle), (24, {**aim_idle, "mixamorigRightHand": ((0.0, 0.445, -0.38), (0.0, 0.0, 0.0))})])

    _record_action(arm_obj, "AimWalk", [
        (0, {**aim_idle, "mixamorigRightHand": ((0.0, 0.42, -0.38), (0.0, 0.0, 0.0)),
             "mixamorigLeftLeg": (None, (0.24, 0, 0)), "mixamorigRightLeg": (None, (-0.22, 0, 0))}),
        (12, {**aim_idle, "mixamorigRightHand": ((0.0, 0.40, -0.38), (0.0, 0.0, 0.0)),
              "mixamorigLeftLeg": (None, (-0.22, 0, 0)), "mixamorigRightLeg": (None, (0.24, 0, 0))}),
        (24, {**aim_idle, "mixamorigRightHand": ((0.0, 0.42, -0.38), (0.0, 0.0, 0.0)),
              "mixamorigLeftLeg": (None, (0.24, 0, 0)), "mixamorigRightLeg": (None, (-0.22, 0, 0))}),
    ])

    _record_action(arm_obj, "Shove", [
        (0, {"mixamorigRightArm": (None, (0.85, 0, 0)), "mixamorigRightHand": ((0, 0.34, -0.25), (0, 0, 0))}),
        (5, {"mixamorigSpine1": (None, (-0.12, 0, 0.14)), "mixamorigRightArm": (None, (1.58, 0, -0.25)),
             "mixamorigLeftArm": (None, (1.35, 0, -0.18)), "mixamorigRightHand": ((-0.05, 0.38, -0.46), (0.12, 0.35, 0))}),
        (12, {"mixamorigRightArm": (None, (0.85, 0, 0)), "mixamorigRightHand": ((0, 0.34, -0.25), (0, 0, 0))}),
    ])

    _record_action(arm_obj, "Hurt", [
        (0, {"mixamorigRightArm": (None, (0.25, 0, 0)), "mixamorigRightHand": ((0, 0.06, -0.12), (0, 0, 0))}),
        (5, {"mixamorigSpine1": (None, (0.22, 0, -0.10)), "mixamorigHead": (None, (0.18, 0, 0.08)),
             "mixamorigRightArm": (None, (-0.15, 0, 0.20)), "mixamorigRightHand": ((0.06, 0.28, -0.05), (0.25, 0, -0.2))}),
        (12, {"mixamorigRightArm": (None, (0.25, 0, 0)), "mixamorigRightHand": ((0, 0.06, -0.12), (0, 0, 0))}),
    ])


def build_and_export(variant: str) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    material = build_character_material(variant)
    arm_obj = build_armature(variant)
    mesh_obj = build_character_geometry(variant, material)

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

    if variant == "player-chenyu":
        _add_player_animations(arm_obj)
    else:
        _add_zombie_animations(arm_obj)

    RAW.mkdir(exist_ok=True)
    out_path = RAW / f"{variant}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out_path.resolve()),
        export_format="GLB",
        export_yup=True,
        export_lights=False,
        export_cameras=False,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
    )
    print(f"Exported {out_path.name}: {len(mesh_obj.data.polygons)} polys, {len(bpy.data.actions)} actions")


if __name__ == "__main__":
    for character in ("zombie-staff", "zombie-supervisor", "player-chenyu"):
        build_and_export(character)
