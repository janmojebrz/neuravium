"""Read-only cleanup inventory. No apply/delete operation exists in this tool."""
import json
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[2]

def cache_path(cache, value):
    path = (cache / value).resolve()
    if not path.is_relative_to(cache.resolve()):
        raise ValueError('Cache reference escapes cache root')
    return path

def inventory(root=ROOT):
    root = Path(root).resolve()
    cache = root / 'data/raw/openalex'
    references = set()
    manifests = 0
    for manifest in sorted((root / 'data/processed').glob('*/manifest.json')):
        body = json.loads(manifest.read_text())
        manifests += 1
        for source in body.get('sources', []):
            if source.get('cache_file'):
                references.add(cache_path(cache, source['cache_file']))
    source = root / 'data/raw/full-corpus/corpus.sqlite3'
    fingerprint = None
    if source.exists():
        before = source.stat()
        with sqlite3.connect(source.as_uri()+'?mode=ro', uri=True) as db:
            db.execute('PRAGMA query_only=ON')
            for body, in db.execute('SELECT body FROM sources'):
                meta = json.loads(body)
                references.add(cache_path(cache, meta['cache_file']))
        after = source.stat()
        fingerprint = {'size': after.st_size, 'mtime_ns': after.st_mtime_ns}
        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            raise ValueError('Source database changed during inventory')
    files = []
    for path in sorted(cache.rglob('*.json')):
        if path.is_symlink():
            raise ValueError('Unexpected cache symlink')
        stat = path.stat()
        files.append({'path': str(path.relative_to(root)), 'bytes': stat.st_size,
                      'allocated_bytes': stat.st_blocks * 512, 'mtime_ns': stat.st_mtime_ns,
                      'known_reference': path in references,
                      'disposition': 'HOLD: explicit provenance reference' if path in references else 'REVIEW ONLY: references may exist in other ledgers/backups',
                      'deletion_authorized': False})
    present = {root / f['path'] for f in files}
    audit_path = root / 'docs/COMPLIANCE_DATA_AUDIT.json'
    audit = json.loads(audit_path.read_text()) if audit_path.exists() else None
    audit_matches = bool(audit and fingerprint and audit['source_size'] == fingerprint['size'] and audit['source_mtime_ns'] == fingerprint['mtime_ns'])
    summary = {'as_of':'2026-12-05', 'operation':'inventory only; no deletion or cache rewriting',
               'files':len(files), 'logical_bytes':sum(f['bytes'] for f in files),
               'allocated_bytes':sum(f['allocated_bytes'] for f in files),
               'version_logical_bytes':sum(f['bytes'] for f in files if '/versions/' in f['path']),
               'known_referenced_files':sum(f['known_reference'] for f in files),
               'missing_known_references':len(references-present), 'manifests_reviewed':manifests,
               'source_database_fingerprint':fingerprint,
               'prior_field_audit_fingerprint_matches':audit_matches,
               'referenced_envelopes_with_abstracts':audit['raw_envelopes_with_nonempty_review_fields'].get('abstract_inverted_index') if audit_matches else None,
               'field_review_scope':'Reuses prior read-only full-corpus field audit when source fingerprint matches; unrelated legacy caches not semantically reviewed.',
               'reference_scope':'Processed snapshot manifest sources and full-corpus source ledger; external backups, other ledgers and unrecorded copies not comprehensively enumerated.',
               'safe_to_delete_files':0, 'deletion_authorized':False,
               'requirements_before_any_cleanup':['Complete all-copy/reference/hold review','Create minimal derivative with original and derivative hashes plus migration audit','Verify backup and restore of required recovery data','Assess applicable rights/retention requests','Obtain explicit user authorization']}
    return summary, files

def main():
    summary, files = inventory()
    private = ROOT/'data/private'
    private.mkdir(exist_ok=True)
    (private/'cache-cleanup-plan.json').write_text(json.dumps({'summary':summary,'files':files},indent=2)+'\n')
    (ROOT/'docs/COMPLIANCE_CLEANUP_PLAN.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary,indent=2))

if __name__ == '__main__':
    main()
