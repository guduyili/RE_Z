import math
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory


class PipelineTests(unittest.TestCase):
    def test_coordinates(self) -> None:
        from coords import to_blender_pos, to_blender_size, to_blender_door_yaw
        self.assertEqual(to_blender_pos(-5, 0, -2.5), (-5, 2.5, 0))
        self.assertEqual(to_blender_size(1, 2, 3), (1, 3, 2))
        self.assertEqual(to_blender_door_yaw("z"), math.pi / 2)
        self.assertEqual(to_blender_door_yaw("x"), 0)

    def test_invalid_binary(self) -> None:
        from verify_glb import read_glb
        with TemporaryDirectory() as output:
            path = Path(output) / "broken.glb"
            path.write_bytes(b"glTF" + bytes(40))
            with self.assertRaisesRegex(ValueError, "GLB_HEADER"):
                read_glb(path)

    def test_reject_invalid_size(self) -> None:
        from blueprint import load_blueprint, validate_structure
        data = load_blueprint()
        data["props"][0]["size"][0] = 0
        with self.assertRaisesRegex(ValueError, "size"):
            validate_structure(data)

    def test_navigation(self) -> None:
        from blueprint import load_blueprint, navigation_rectangles
        rectangles = list(navigation_rectangles(load_blueprint()))
        self.assertTrue(rectangles)
        for x0, x1, z0, z1 in rectangles:
            self.assertFalse(x0 < -13 and x1 > -20 and z0 < -2 and z1 > -10)
            self.assertFalse(x0 < -3.4 < x1 and z0 < -2.5 < z1)
        self.assertTrue(any(a < 0 < b and c < 0 < d for a, b, c, d in rectangles))

    def test_scalar_cannot_replace_object(self) -> None:
        from blueprint import load_blueprint, validate_structure
        data = dict(load_blueprint())
        data["rooms"] = 5
        with self.assertRaisesRegex(ValueError, "rooms"):
            validate_structure(data)

    def test_glb_rejects_navigation_crossing_boundary(self) -> None:
        from blueprint import load_blueprint
        from verify_glb import verify_nav
        from contracts import Document
        verify_nav_data: Document = {
            "asset": {"version": "2.0"}, "scenes": [{"nodes": [0]}], "nodes": [{"name": "NAV_WALKABLE", "mesh": 0}],
            "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
            "accessors": [{"min": [-13.05, 0, -7], "max": [-11, 0, -4]}],
        }
        with self.assertRaisesRegex(ValueError, "NAV_R04"):
            verify_nav(verify_nav_data, {"name": "NAV_WALKABLE", "mesh": 0}, load_blueprint())
