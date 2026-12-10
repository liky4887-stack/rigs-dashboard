"""Frontend conventions for the standalone rigs dashboard. Own rules, same bar as the owner's other systems."""
import hashlib
import pathlib
import re
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
CSS = (ROOT / "public/css/dash.css").read_text(encoding="utf-8")
APP = (ROOT / "public/js/app.js").read_text(encoding="utf-8")
HTML = (ROOT / "index.html").read_text(encoding="utf-8")


class TestCssRtl(unittest.TestCase):
    def test_no_physical_side_properties(self):
        # RTL-first: logical properties only, so Arabic and English both lay out correctly.
        for bad in ["margin-left", "margin-right", "padding-left", "padding-right",
                    "border-left", "border-right", "text-align:left", "text-align: left",
                    "text-align:right", "text-align: right", "float:left", "float:right"]:
            self.assertNotIn(bad, CSS, bad)

    def test_no_thmanyah(self):
        # Thmanyah is a commercial font; this build is free tools and OFL fonts only.
        self.assertNotIn("Thmanyah", CSS)
        self.assertNotIn("Thmanyah", HTML)
        self.assertNotIn("Thmanyah", APP)

    def test_no_external_urls(self):
        # Fonts and assets are self-hosted; nothing hot-linked.
        self.assertNotIn("http://", CSS)
        self.assertNotIn("https://", CSS)


class TestJsHygiene(unittest.TestCase):
    def test_no_innerhtml(self):
        self.assertNotIn("innerHTML", APP)
        self.assertNotIn("insertAdjacentHTML", APP)

    def test_tree_click_targets_come_from_model(self):
        self.assertIn("data-node", APP)


class TestFiles(unittest.TestCase):
    def test_referenced_assets_exist(self):
        for src in re.findall(r'(?:src|href)="(public/[^"]+)"', HTML):
            self.assertTrue((ROOT / src.split("?", 1)[0]).is_file(), src)
        for font in re.findall(r'url\("\.\./(fonts/[^"]+)"\)', CSS):
            self.assertTrue((ROOT / "public" / font).is_file(), font)

    def test_dashboard_scripts_are_content_versioned(self):
        # Unversioned asset URLs can let browsers mix releases across a deployment.
        sources = re.findall(r'<script src="(public/js/[^"]+)"', HTML)
        sources += re.findall(r'<link rel="stylesheet" href="(public/css/[^"]+)"', HTML)
        self.assertEqual(len(sources), 8)
        for source in sources:
            path, separator, version = source.partition("?v=")
            self.assertTrue(separator, source)
            expected = hashlib.sha256((ROOT / path).read_bytes()).hexdigest()[:12]
            self.assertEqual(version, expected, f"Refresh the cache version for {path}")

    def test_public_gate_has_no_fixture_and_clean_legacy_routes(self):
        self.assertIn('<template id="dashboard-template">', HTML)
        self.assertNotIn("RD-", HTML)
        self.assertFalse((ROOT / "public/js/empty.js").exists())
        self.assertNotIn('id="authbtn"', HTML)
        rules = {tuple(line.split()) for line in (ROOT / "_redirects").read_text().splitlines()}
        for path in ["/worker", "/worker.html", "/index.html"]:
            self.assertIn((path, "/", "301!"), rules)

    def test_vendor_bundle_hash_matches_db_loader(self):
        # db.js lazy-loads the vendored supabase-js with a content hash; a stale hash
        # silently serves an old bundle.
        db = (ROOT / "public/js/db.js").read_text(encoding="utf-8")
        url = re.search(r'VENDOR_URL = "([^"]+)"', db).group(1)
        path, _, version = url.partition("?v=")
        expected = hashlib.sha256((ROOT / path).read_bytes()).hexdigest()[:12]
        self.assertEqual(version, expected, "Refresh VENDOR_URL in public/js/db.js")

    def test_node_suite_passes(self):
        r = subprocess.run(["node", "--test", "tests/js/model.test.js", "tests/js/db.test.js"], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout[-2000:] + r.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
