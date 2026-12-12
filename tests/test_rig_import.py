import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile
from scripts.rig_import_inventory import inventory


class PrivateInventoryTests(unittest.TestCase):
    def test_inventory_preserves_both_content_and_record_identity(self):
        with tempfile.TemporaryDirectory() as root:
            zip_path = Path(root) / 'fixture.zip'
            with ZipFile(zip_path, 'w') as z:
                z.writestr('a/manual.pdf', b'fixture A')
                z.writestr('b/manual.pdf', b'fixture B')
                z.writestr('c/copy.pdf', b'fixture A')
                z.writestr('d/unknown.dat', b'unrecognized')
                z.writestr('../not-extracted.pdf', b'never open')
            rows = inventory([zip_path])
            self.assertEqual(len(rows), 5)
            self.assertNotEqual(rows[0]['sha256'], rows[1]['sha256'])
            self.assertEqual(rows[0]['sha256'], rows[2]['sha256'])
            self.assertEqual(rows[0]['identical_content_count'], 2)
            self.assertTrue(rows[0]['same_name_different_bytes'])
            self.assertEqual(rows[3]['hold_reason'], 'format_requires_review')
            self.assertEqual(rows[4]['hold_reason'], 'unsafe_path')
            self.assertNotIn('sha256', rows[4])
            self.assertTrue(all(r['approved_asset_id'] is None and r['detected_class'] is None for r in rows))
