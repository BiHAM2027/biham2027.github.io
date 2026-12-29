"""Checks for the dynamic demo's explicit static export boundary."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("biham_site", Path(__file__).resolve().parents[1] / "site.py")
site = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(site)


class DemoExportTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        assets = self.root / "assets/web/demo"
        assets.mkdir(parents=True)
        (assets / "engine.wasm").write_bytes(b"\0asm\x01\0\0\0")
        (assets / "policy.onnx").write_bytes(b"test-policy")
        (self.root / "private.pdf").write_bytes(b"private research source")
        (self.root / "index.html").write_text('<script data-assets="assets/web/demo/assets.json"></script>')
        self.manifest = assets / "assets.json"
        self.write_manifest(["assets/web/demo/engine.wasm", "assets/web/demo/policy.onnx"])
        self.patch = patch.object(site, "ROOT", self.root)
        self.patch.start()
        self.addCleanup(self.patch.stop)

    def write_manifest(self, files):
        self.manifest.write_text(json.dumps({"files": files}))

    def test_export_copies_dynamic_binary_dependencies_and_excludes_private_source(self):
        output = self.root / "output"
        site.export(output)
        self.assertEqual((output / "assets/web/demo/engine.wasm").read_bytes(), b"\0asm\x01\0\0\0")
        self.assertTrue((output / "assets/web/demo/policy.onnx").is_file())
        self.assertFalse((output / "private.pdf").exists())

    def test_custom_404_remains_exported_after_resource_links_are_updated(self):
        (self.root / "404.html").write_text("<h1>Resource not available yet</h1>")
        output = self.root / "output"
        site.export(output)
        self.assertEqual((output / "404.html").read_text(), "<h1>Resource not available yet</h1>")

    def test_manifest_cannot_expose_private_or_parent_paths(self):
        for entry in ["private.pdf", "../private.pdf", "/etc/passwd", "assets/web/demo/../../../private.pdf", "https://example.com/policy.onnx"]:
            with self.subTest(entry=entry):
                self.write_manifest([entry])
                with self.assertRaises(ValueError):
                    site.site_files()

    def test_manifest_cannot_export_a_symlink_to_private_data(self):
        link = self.root / "assets/web/demo/linked.onnx"
        link.symlink_to(self.root / "private.pdf")
        self.write_manifest(["assets/web/demo/linked.onnx"])
        with self.assertRaises(ValueError):
            site.site_files()

    def test_missing_dependency_fails_before_writing_export(self):
        self.write_manifest(["assets/web/demo/missing.wasm"])
        output = self.root / "output"
        with self.assertRaises(ValueError):
            site.export(output)
        self.assertFalse(output.exists())

    def test_existing_unrelated_output_is_preserved(self):
        output = self.root / "output"
        output.mkdir()
        (output / "research-notes.txt").write_text("keep me")
        with self.assertRaises(ValueError):
            site.export(output)
        self.assertEqual((output / "research-notes.txt").read_text(), "keep me")
        self.assertFalse((output / "index.html").exists())


class LiveTerrainPackageTests(unittest.TestCase):
    def runtime_files(self):
        manifest = json.loads((site.ROOT / "assets/web/demo/assets.json").read_text())
        return {name: site.ROOT / name for name in manifest["files"]}

    def test_every_terrain_manifest_includes_its_physics_map_and_visuals(self):
        exported = self.runtime_files()
        prefix = "assets/web/demo/scenes/"
        scenes = json.loads(exported[prefix + "scenes.json"].read_text())
        self.assertEqual({scene["id"] for scene in scenes},
                         {"full-course", "flat", "stairs", "stones", "hole", "downslope", "limbo", "hurdle", "pillar", "door"})
        for scene in scenes:
            with self.subTest(scene=scene["id"]):
                self.assertIn(prefix + scene["xml"], exported)
                self.assertIn(prefix + scene["id"] + "-geoms.json", exported)
                cloud = exported[prefix + scene["cloud"]]
                self.assertEqual(cloud.stat().st_size, scene["points"] * 3 * 4)

    def test_terrain_mesh_buffers_cover_every_rendered_mesh(self):
        exported = self.runtime_files()
        prefix = "assets/web/demo/scenes/"
        mesh_ids, mesh_names = set(), set()
        for name in ["render-meshes", "extra-render-meshes"]:
            metadata = json.loads(exported[prefix + name + ".json"].read_text())
            buffer_size = exported[prefix + name + ".bin"].stat().st_size
            for mesh in metadata["meshes"]:
                mesh_ids.add(mesh["id"])
                mesh_names.add(mesh["name"])
                self.assertLessEqual(mesh["vertex_offset_bytes"] + mesh["vertex_count"] * 12, buffer_size)
                self.assertLessEqual(mesh["face_offset_bytes"] + mesh["face_count"] * 12, buffer_size)
        scenes = json.loads(exported[prefix + "scenes.json"].read_text())
        for scene in scenes:
            geoms = json.loads(exported[prefix + scene["id"] + "-geoms.json"].read_text())
            for geom in geoms:
                if geom["type"] == 7:
                    with self.subTest(scene=scene["id"], geom=geom["id"]):
                        self.assertTrue(geom.get("mesh_name") in mesh_names or geom["data_id"] in mesh_ids)

    def test_full_course_keeps_the_route_and_return_lane_collisions(self):
        import math
        exported = self.runtime_files()
        prefix = "assets/web/demo/scenes/"
        scenes = json.loads(exported[prefix + "scenes.json"].read_text())
        course = next(scene["course"] for scene in scenes if scene["id"] == "full-course")
        self.assertEqual(course["domain_order"], ["stairs", "stones", "hole", "downslope", "limbo", "hurdle", "pillar", "door"])
        length = sum(math.dist(a, b) for a, b in zip(course["path"], course["path"][1:]))
        self.assertAlmostEqual(length, course["length"])
        self.assertAlmostEqual(length, 17)
        self.assertIn(prefix + course["sections"], exported)
        geoms = json.loads(exported[prefix + "full-course-geoms.json"].read_text())
        # Return-lane obstacles belong to welded terrain bodies, not the robot.
        self.assertTrue(any(geom["body_id"] > 0 and not geom["is_robot"] and geom["contype"] for geom in geoms))

    def test_disabled_demo_is_not_exported(self):
        _, exported = site.site_files()
        self.assertFalse(any(name.startswith("assets/web/demo/") for name in exported))
        self.assertIn("assets/web/videos/course.mp4", exported)


if __name__ == "__main__":
    unittest.main()
