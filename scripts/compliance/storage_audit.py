"""Non-destructive storage/reference audit. No deletion, activation or network mode."""
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3
import time

ROOT = Path(__file__).resolve().parents[2]


def confined(root, value):
    path = root / value
    if not path.resolve().is_relative_to(root.resolve()):
        raise ValueError('Reference escapes project')
    if any(p.is_symlink() for p in (path, *path.parents)):
        raise ValueError('Symlink requires separate review')
    return path


def files_under(path, held_symlinks=None):
    if path.is_symlink():
        if held_symlinks is not None:
            held_symlinks.append(path)
            return []
        raise ValueError('Symlink requires separate review')
    if path.is_file():
        return [path]
    if not path.exists():
        return []
    files = []
    for child in sorted(path.iterdir()):
        files.extend(files_under(child, held_symlinks))
    return files


def summary(root, name):
    held = []
    files = files_under(confined(root, name), held)
    stats = [p.stat() for p in files]
    return {'path': name, 'files': len(files),
            'logical_bytes': sum(s.st_size for s in stats),
            'allocated_bytes': sum(s.st_blocks * 512 for s in stats),
            'symlink_entries_held': len(held)}


class Hasher:
    """Bound sequential reads to 128 MiB/s to limit interference with the demo."""
    def __init__(self, rate=128 * 1024 * 1024):
        self.rate = rate

    def digest(self, path):
        before = path.stat()
        hashed = hashlib.sha256()
        began = time.monotonic()
        read = 0
        with path.open('rb') as stream:
            while chunk := stream.read(1024 * 1024):
                hashed.update(chunk)
                read += len(chunk)
                if self.rate:
                    delay = read / self.rate - (time.monotonic() - began)
                    if delay > 0:
                        time.sleep(delay)
        after = path.stat()
        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            raise ValueError('File changed during hashing')
        return hashed.hexdigest()


def source_references(root):
    refs, ledgers = set(), []
    default = root / 'data/raw/openalex'

    def add(meta, default_cache=default):
        if not meta.get('cache_file'):
            return
        base = Path(meta.get('cache_root') or default_cache)
        if not base.is_absolute():
            base = root / base
        path = confined(root, base / meta['cache_file'])
        refs.add(path.relative_to(root).as_posix())

    for path in sorted((root / 'data/processed').glob('*/manifest.json')):
        body = json.loads(path.read_text())
        for item in body.get('sources', []):
            add(item)
        ledgers.append(path.relative_to(root).as_posix())
    databases = [root / 'data/raw/full-corpus/corpus.sqlite3']
    databases.extend(sorted((root / 'data/raw/updates').glob('*/*.sqlite3')))
    fingerprints = []
    for path in databases:
        if not path.exists():
            continue
        before = path.stat()
        with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)) as db:
            db.execute('PRAGMA query_only=ON')
            if db.execute("SELECT 1 FROM sqlite_master WHERE name='sources' AND type='table'").fetchone():
                for body, in db.execute('SELECT body FROM sources'):
                    # Acquisition deltas use a run-relative default; materialized
                    # forks carry explicit roots and older corpus refs use default.
                    add(json.loads(body), path.parent / 'openalex' if path.name == 'delta.sqlite3' else default)
                ledgers.append(path.relative_to(root).as_posix())
        after = path.stat()
        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            raise ValueError('Ledger changed during audit')
        fingerprints.append({'path': path.relative_to(root).as_posix(),
                             'bytes': after.st_size, 'mtime_ns': after.st_mtime_ns})
    return sorted(refs), ledgers, fingerprints


def duplicate_pairs(root, cache, hasher):
    pairs, unmatched = [], []
    for path in sorted(confined(root, cache).glob('*.json')):
        confined(root, path)
        sha = hasher.digest(path)
        version = confined(root, path.parent / 'versions' / (sha + '.json'))
        if version.exists() and version.stat().st_size == path.stat().st_size and hasher.digest(version) == sha:
            pairs.append({'url_cache_path': path.relative_to(root).as_posix(),
                          'retained_version_path': version.relative_to(root).as_posix(),
                          'sha256': sha, 'bytes': path.stat().st_size,
                          'allocated_bytes': path.stat().st_blocks * 512})
        else:
            unmatched.append(path.relative_to(root).as_posix())
    return pairs, unmatched


def main():
    root = ROOT
    pointer_before = (root / 'data/active.json').read_bytes()
    refs, ledgers, fingerprints = source_references(root)
    roots = ['data/raw/full-corpus', 'data/raw/expansion', 'data/raw/updates',
             'data/processed', 'data/indexes', '.next', 'node_modules', '.npm-cache',
             'public/design-previews', 'data/private', 'tsconfig.tsbuildinfo']
    inventory = [summary(root, name) for name in roots]
    snapshots = [summary(root, p.relative_to(root).as_posix())
                 for p in sorted((root / 'data/processed').iterdir()) if p.is_dir()]
    caches = ['data/raw/openalex']
    caches.extend(p.parent.relative_to(root).as_posix() for p in sorted((root / 'data/raw/updates').rglob('versions')) if p.is_dir())
    hasher = Hasher()
    cache_rows, pairs, unmatched = [], [], []
    for cache in caches:
        cache_rows.append(summary(root, cache))
        found, missing = duplicate_pairs(root, cache, hasher)
        pairs.extend(found)
        unmatched.extend(missing)
        # Preserve expensive completed hash work before processing another root.
        (root / 'data/private/storage-hash-checkpoint.json').write_text(json.dumps(
            {'completed_caches': cache_rows, 'pairs': pairs, 'unmatched': unmatched}, indent=2) + '\n')
    missing = [name for name in refs if not confined(root, name).is_file()]
    if (root / 'data/active.json').read_bytes() != pointer_before:
        raise ValueError('Active pointer changed during audit; review again')
    public = {'audited_at': datetime.now(timezone.utc).isoformat(), 'operation': 'read-only inventory and hashes; no cleanup',
              'active_snapshot': json.loads(pointer_before)['snapshot'], 'active_pointer_unchanged': True,
              'storage': inventory, 'snapshots': snapshots, 'caches': cache_rows,
              'source_ledgers': ledgers, 'source_fingerprints': fingerprints,
              'referenced_files': len(refs), 'missing_references': len(missing),
              'duplicate_pairs': len(pairs), 'duplicate_url_bytes': sum(p['bytes'] for p in pairs),
              'duplicate_url_allocated_bytes': sum(p['allocated_bytes'] for p in pairs),
              'unmatched_url_files': len(unmatched), 'deletion_authorized': False,
              'verified_independent_backup': False,
              'limitations': 'No external-backup/legal-hold inventory. Allocated blocks are summed per file, not unique APFS physical storage or guaranteed freed space. URL entries remain operational dependencies; preserve version evidence and restore mapping.'}
    private = root / 'data/private/storage-cleanup-audit.json'
    private.write_text(json.dumps({'summary': public, 'references': refs, 'missing': missing,
                                   'duplicate_pairs': pairs, 'unmatched': unmatched}, indent=2) + '\n')
    (root / 'docs/STORAGE_AUDIT.json').write_text(json.dumps(public, indent=2) + '\n')
    print(json.dumps({k: public[k] for k in ['audited_at', 'referenced_files', 'missing_references', 'duplicate_pairs', 'duplicate_url_bytes', 'unmatched_url_files', 'active_pointer_unchanged']}))
    if missing:
        raise SystemExit('Missing source references: cleanup remains blocked; inspect private report')


if __name__ == '__main__':
    main()
