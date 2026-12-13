"""Geometry is authored in game metres. Only this module switches axes."""
from __future__ import annotations

import math
from typing import TYPE_CHECKING
from collections.abc import Sequence

if TYPE_CHECKING:
    import bpy

Vec = tuple[float, float, float]


def to_blender_pos(tx: float, ty: float, tz: float) -> Vec:
    return tx, -tz, ty


def to_blender_size(sx: float, sy: float, sz: float) -> Vec:
    return sx, sz, sy


def to_blender_door_yaw(axis: str) -> float:
    if axis not in ("x", "z"):
        raise ValueError(f"Rule[AXIS] {axis!r}, expected x or z")
    return math.pi / 2 if axis == "z" else 0.0


def link(name: str, mesh: bpy.types.Mesh | None = None) -> bpy.types.Object:
    import bpy
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def anchor(name: str, position: Sequence[float], yaw: float = 0) -> None:
    obj = link(name)
    obj.location = to_blender_pos(*position)
    obj.rotation_euler.z = yaw


class Batch:
    """Accumulate primitives into a single mesh before shading and unwrapping."""

    def __init__(self, bevel: float = 0.015) -> None:
        import bmesh
        self.mesh = bmesh.new()
        self.bevel = bevel

    def box(self, position: Sequence[float], size: Sequence[float], bevel: float | None = None, yaw: float = 0) -> None:
        import bmesh
        from mathutils import Matrix
        transform = (Matrix.Translation(to_blender_pos(*position)) @ Matrix.Rotation(yaw, 4, "Z")
                     @ Matrix.Diagonal((*to_blender_size(*size), 1)))
        verts = bmesh.ops.create_cube(self.mesh, size=1, matrix=transform)["verts"]
        radius = min(self.bevel if bevel is None else bevel, min(size) * 0.23)
        if radius:
            edges = {edge for vert in verts for edge in vert.link_edges}
            bmesh.ops.bevel(self.mesh, geom=list(edges), offset=radius, segments=1, affect="EDGES")

    def pipe(self, position: Sequence[float], radius: float, length: float, axis: str, sides: int = 12) -> None:
        import bmesh
        from mathutils import Matrix
        angle = 0 if axis == "y" else math.pi / 2
        transform = Matrix.Translation(to_blender_pos(*position)) @ Matrix.Rotation(angle, 4, "Y" if axis == "x" else "X")
        bmesh.ops.create_cone(self.mesh, cap_ends=True, segments=sides, radius1=radius, radius2=radius,
                              depth=length, matrix=transform)

    def finish(self, name: str, material: bpy.types.Material | None = None, repeat: float = 2.4) -> bpy.types.Object:
        import bpy
        self.mesh.normal_update()
        if material:
            self._project(repeat)
        mesh = bpy.data.meshes.new(name)
        self.mesh.to_mesh(mesh)
        self.mesh.free()
        mesh.update()
        obj = link(name, mesh)
        if material:
            mesh.materials.append(material)
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
            if hasattr(bpy.types, "WeightedNormalModifier"):
                modifier = obj.modifiers.new("Weighted", "WEIGHTED_NORMAL")
                modifier.keep_sharp = True
                modifier.weight = 80
        return obj

    def _project(self, repeat: float) -> None:
        uv = self.mesh.loops.layers.uv.new("UVMap")
        for face in self.mesh.faces:
            axis = max(range(3), key=lambda i: abs(face.normal[i]))
            u, v = ((1, 2), (0, 2), (0, 1))[axis]
            for loop in face.loops:
                p = loop.vert.co
                loop[uv].uv = p[u] / repeat, p[v] / repeat
