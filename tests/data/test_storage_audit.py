import hashlib
import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts/data'))
from vandy_pipeline.client import Client, PipelineError, digest, encode

SPEC = importlib.util.spec_from_file_location('storage_audit', Path(__file__).resolve().parents[2] / 'scripts/compliance/storage_audit.py')
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)


class StorageAuditTests(unittest.TestCase):
    def test_hash_verified_duplicates_and_corrupt_version(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            cache = root / 'cache'
            (cache / 'versions').mkdir(parents=True)
            for name, payload, retained in [('good', b'original', b'original'), ('bad', b'changed', b'corrupt')]:
                (cache / (name + '.json')).write_bytes(payload)
                (cache / 'versions' / (hashlib.sha256(payload).hexdigest() + '.json')).write_bytes(retained)
            pairs, missing = audit.duplicate_pairs(root, 'cache', audit.Hasher(rate=0))
            self.assertEqual([p['url_cache_path'] for p in pairs], ['cache/good.json'])
            self.assertEqual(missing, ['cache/bad.json'])
            self.assertEqual((cache / 'good.json').read_bytes(), b'original')

    def test_escape_and_symlink_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            with self.assertRaises(ValueError):
                audit.confined(root, '../escape')
            (root / 'target').write_text('keep')
            (root / 'link').symlink_to(root / 'target')
            with self.assertRaises(ValueError):
                audit.files_under(root / 'link')
            row = audit.summary(root, '.')
            self.assertEqual(row['symlink_entries_held'], 1)
            self.assertEqual(row['logical_bytes'], 4)

    def test_update_ledger_custom_cache_root_and_missing_reference(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            (root / 'data/processed').mkdir(parents=True)
            run = root / 'data/raw/updates/run'
            run.mkdir(parents=True)
            with sqlite3.connect(run / 'delta.sqlite3') as db:
                db.execute('CREATE TABLE sources(body TEXT)')
                db.execute('INSERT INTO sources VALUES(?)', (json.dumps({'cache_root': str(run / 'cache'), 'cache_file': 'versions/missing.json'}),))
                db.execute('INSERT INTO sources VALUES(?)', (json.dumps({'cache_file': 'versions/run-relative.json'}),))
            refs, ledgers, fingerprints = audit.source_references(root)
            self.assertEqual(refs, ['data/raw/updates/run/cache/versions/missing.json',
                                    'data/raw/updates/run/openalex/versions/run-relative.json'])
            self.assertEqual(len(ledgers), 1)
            self.assertEqual(len(fingerprints), 1)
            self.assertFalse((root / refs[0]).exists())

    def test_version_only_cache_cannot_replace_operational_url_entry(self):
        # Demonstrate the blocker using synthetic metadata, never moving real caches.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            (root / 'versions').mkdir()
            url = 'https://api.openalex.org/institutions/I200719446'
            payload = {'id': 'https://openalex.org/I200719446'}
            envelope = {'url': url, 'response': payload, 'response_sha256': digest(encode(payload)),
                        'retrieved_at': '2026-12-06T00:00:00+00:00', 'usage_headers': {}}
            encoded = encode(envelope)
            (root / 'versions' / (digest(encoded) + '.json')).write_bytes(encoded)
            with patch.object(Client, '_fetch', side_effect=AssertionError('No network permitted')):
                with self.assertRaisesRegex(PipelineError, 'Cache miss'):
                    Client(root, offline=True).get('/institutions/I200719446')
                # A mapped byte-exact restore makes offline replay work again.
                (root / (digest(url.encode()) + '.json')).write_bytes(encoded)
                self.assertEqual(Client(root, offline=True).get('/institutions/I200719446'), payload)


if __name__ == '__main__':
    unittest.main()
