"""Test copy-on-write cache deduplication on synthetic fixtures only.

No command-line data paths or cleanup/apply mode. Real caches are never changed.
"""
import ctypes
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'data'))
from vandy_pipeline.client import Client, digest, encode, write_json


def clone_fixture(source, target):
    if sys.platform != 'darwin':
        raise OSError('This probe requires macOS clonefile support')
    if source.is_symlink() or target.exists() or target.is_symlink():
        raise ValueError('Only a regular fixture and an absent target are allowed')
    library = ctypes.CDLL('/usr/lib/libSystem.B.dylib', use_errno=True)
    clone = library.clonefile
    clone.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int]
    clone.restype = ctypes.c_int
    if clone(bytes(source), bytes(target), 0) != 0:
        raise OSError(ctypes.get_errno(), 'Synthetic clonefile probe failed')


def probe(parent):
    with tempfile.TemporaryDirectory(prefix='synthetic-cache-clone-', dir=parent) as directory:
        cache = Path(directory)
        (cache / 'versions').mkdir()
        url = 'https://api.openalex.org/institutions/I99999999999999'
        payload = {'id': 'https://openalex.org/I99999999999999', 'TEST_ONLY': 'original'}
        envelope = {'url': url, 'response': payload, 'response_sha256': digest(encode(payload)),
                    'retrieved_at': '2026-12-10T00:00:00+00:00', 'usage_headers': {}}
        raw = encode(envelope)
        sha = digest(raw)
        version = cache / 'versions' / (sha + '.json')
        version.write_bytes(raw)
        operational = cache / (digest(url.encode()) + '.json')
        clone_fixture(version, operational)
        assert version.stat().st_ino != operational.stat().st_ino, 'Hard links are not acceptable'
        assert version.stat().st_dev == operational.stat().st_dev
        assert hashlib.sha256(operational.read_bytes()).hexdigest() == sha
        with patch.object(Client, '_fetch', side_effect=AssertionError('Network forbidden')):
            offline = Client(cache, offline=True)
            assert offline.get('/institutions/I99999999999999') == payload
            assert offline.requests == 0
            assert offline.sources[0]['cache_file'] == 'versions/' + sha + '.json'
        replacement = {**payload, 'TEST_ONLY': 'refreshed'}
        # Exercise the real atomic cache writer using a mocked transport, not an API.
        with patch.object(Client, '_fetch', return_value=(replacement, {})) as transport:
            refreshed = Client(cache, refresh=True)
            assert refreshed.get('/institutions/I99999999999999') == replacement
            assert transport.call_count == 1
        assert version.read_bytes() == raw, 'Refresh must not mutate pinned source bytes'
        assert json.loads(operational.read_text())['response'] == replacement
        after = refreshed.sources[0]['cache_file']
        assert (cache / after).exists() and after != 'versions/' + sha + '.json'
        with patch.object(Client, '_fetch', side_effect=AssertionError('Network forbidden')):
            assert Client(cache, offline=True).get('/institutions/I99999999999999') == replacement
        return {'checked_at': datetime.now(timezone.utc).isoformat(), 'synthetic_only': True,
                'clonefile_supported': True, 'distinct_inodes': True,
                'byte_exact_initial_clone': True, 'offline_replay': True,
                'pinned_source_unchanged_after_refresh': True, 'new_version_retained': True,
                'network_requests': 0, 'real_cache_files_changed': 0,
                'storage_reclaimed_bytes': 0,
                'limitations': 'Same-volume copy-on-write capability test only. No real deduplication or physical saving measurement. Backup/restore, current pair hashes, legal holds and separate approval remain mandatory.'}


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[2]
    result = probe(root / 'data/private')
    write_json(root / 'docs/compliance/cache-clone-probe.json', result)
    print(json.dumps(result, indent=2))
