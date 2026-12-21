"""Read-only field/rights-scope inventory. Reports counts only, never personal content."""
from collections import Counter
import json
from pathlib import Path
import sqlite3
import time

ROOT=Path(__file__).resolve().parents[2]
REVIEW_KEYS={'abstract','abstract_inverted_index','fulltext','full_text','email','email_address','phone','phone_number','raw_affiliation_strings','pdf_url','landing_page_url'}

def review_fields(value):
    found=set()
    if isinstance(value,dict):
        for key,item in value.items():
            if key in REVIEW_KEYS and item:found.add(key)
            # Inverted-index keys are words, not metadata fields named 'abstract'/'fulltext'.
            if key!='abstract_inverted_index' and isinstance(item,(dict,list)):found.update(review_fields(item))
    elif isinstance(value,list):
        for item in value:
            # Inverted-index keys are words, not metadata fields named 'abstract'/'fulltext'.
            if key!='abstract_inverted_index' and isinstance(item,(dict,list)):found.update(review_fields(item))
    return found

def audit(root=ROOT):
    root=Path(root);began=time.monotonic();source=root/'data/raw/full-corpus/corpus.sqlite3'
    before=source.stat();db=sqlite3.connect(source.as_uri()+'?mode=ro',uri=True);db.execute('PRAGMA query_only=ON')
    counts=Counter();work_keys=Counter();author_keys=Counter()
    for body, in db.execute('SELECT body FROM works'):
        row=json.loads(body);work_keys.update(row.keys());counts['normalized_works']+=1
        counts.update({'normalized_'+k:1 for k in review_fields(row)})
        for author in row['authorships']:author_keys.update(author.keys())
    cache_keys=Counter();seen=set();missing=0
    for body, in db.execute('SELECT body FROM sources'):
        meta=json.loads(body);relative=meta['cache_file'];path=root/'data/raw/openalex'/relative
        if str(path) in seen:continue
        seen.add(str(path))
        if not path.is_file():missing+=1;continue
        envelope=json.loads(path.read_text());counts['source_envelopes']+=1
        # Presence means content/links were retained in private raw evidence, not exposed by the app.
        cache_keys.update(review_fields(envelope['response']))
        if counts['source_envelopes']%1000==0:print('Reviewed cached source envelopes',counts['source_envelopes'],flush=True)
    db.close();after=source.stat();assert (before.st_size,before.st_mtime_ns)==(after.st_size,after.st_mtime_ns)
    result={'as_of':'2026-12-05','source_database':'data/raw/full-corpus/corpus.sqlite3','source_size':after.st_size,'source_mtime_ns':after.st_mtime_ns,'normalized_work_fields':dict(work_keys),'normalized_authorship_fields':dict(author_keys),'counts':dict(counts),'raw_envelopes_with_nonempty_review_fields':dict(cache_keys),'missing_envelopes':missing,'scope':'All accepted normalized work bodies and unique source envelopes referenced by the full-corpus ledger only; not unrelated legacy caches. Key-presence review is not a semantic sensitive-data or copyright clearance.','seconds':time.monotonic()-began}
    (root/'docs/COMPLIANCE_DATA_AUDIT.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2));return result

if __name__=='__main__':audit()
