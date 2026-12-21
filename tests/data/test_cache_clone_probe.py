import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location('cache_clone_probe', Path(__file__).resolve().parents[2] / 'scripts/compliance/cache_clone_probe.py')
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


@unittest.skipUnless(sys.platform == 'darwin', 'macOS copy-on-write fixture probe')
class CacheCloneProbeTests(unittest.TestCase):
    def test_clone_keeps_offline_replay_and_immutable_versions(self):
        with tempfile.TemporaryDirectory() as directory:
            report = module.probe(Path(directory))
            self.assertTrue(report['pinned_source_unchanged_after_refresh'])
            self.assertTrue(report['offline_replay'])
            self.assertEqual(report['real_cache_files_changed'], 0)

    def test_existing_target_and_symlink_are_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, target = root / 'source', root / 'target'
            source.write_text('fixture')
            target.write_text('keep')
            with self.assertRaises(ValueError):
                module.clone_fixture(source, target)
            link = root / 'link'
            link.symlink_to(source)
            with self.assertRaises(ValueError):
                module.clone_fixture(link, root / 'absent')
            self.assertEqual(target.read_text(), 'keep')
