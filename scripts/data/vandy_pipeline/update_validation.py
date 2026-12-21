"""Offline candidate gate. No network, source mutation, activation or deletion."""
from contextlib import closing
import json
from pathlib import Path
import re
import sqlite3
import time

from .application import file_hash
from .client import now,write_json
from .model import require

def validate_candidate(root,snapshot):
    root=Path(root).resolve();began=time.monotonic()
    require(bool(re.fullmatch(r'corpus-[0-9TZ]+',snapshot)),'Invalid candidate name')
    target=root/'data/processed'/snapshot
    m=json.loads((target/'manifest.json').read_text())
    source=(root/m['source_database']).resolve()
    require(source.is_relative_to(root/'data/raw'),'Invalid source path')
    require(m['format']=='corpus-app-2' and m['validation']['quick_check']=='ok','Invalid candidate format')
    require(source.stat().st_size==m['source_size'] and source.stat().st_mtime_ns==m['source_mtime_ns'],'Candidate source fingerprint changed')
    require(file_hash(target/'app.sqlite3')==m['database_sha256'],'Candidate projection hash changed')
    provenance=None
    if (m.get('freshness') or {}).get('run'):
        from .updates import verify_delta_provenance
        run=m['freshness']['run']
        require(bool(re.fullmatch(r'recent-[A-Za-z0-9_-]{1,60}',run)),'Invalid provenance run')
        provenance=verify_delta_provenance(root/'data/raw/updates'/run)
    idx=root/'data/indexes'/snapshot
    im=json.loads((idx/'manifest.json').read_text())
    require(im['projection_sha256']==m['database_sha256'] and file_hash(idx/'latest.sqlite3')==im['sha256'],'Publication index checksum mismatch')
    with closing(sqlite3.connect((target/'app.sqlite3').as_uri()+'?mode=ro',uri=True)) as db:
        db.execute('PRAGMA query_only=ON');db.execute('PRAGMA cache_size=-32768')
        db.execute('ATTACH DATABASE ? AS source',(source.as_uri()+'?mode=ro',))
        require(db.execute('PRAGMA quick_check').fetchone()[0]=='ok','Candidate SQLite integrity failure')
        coverage=json.loads(db.execute("SELECT body FROM metadata WHERE key='coverage'").fetchone()[0])
        engine=json.loads(db.execute("SELECT body FROM metadata WHERE key='intelligence'").fetchone()[0])
        if (m.get('freshness') or {}).get('run'):
            checks_file=root/'data/raw/updates'/m['freshness']['run']/'delta.sqlite3'
            with closing(sqlite3.connect(checks_file.as_uri()+'?mode=ro',uri=True)) as checks:
                if checks.execute("SELECT 1 FROM sqlite_master WHERE name='window_checks'").fetchone():
                    for wid,body,reason in checks.execute('SELECT id,body,reason FROM window_checks'):
                        short=wid.rsplit('/',1)[1]
                        if reason:
                            require(m['freshness'].get('reviewRequired') and not db.execute('SELECT 1 FROM publications WHERE id=?',(short,)).fetchone() and db.execute('SELECT 1 FROM source.rejected WHERE id=?',(wid,)).fetchone(),'Verified source exclusion not reflected; candidate needs reconciliation')
                        else:
                            raw=json.loads(body);row=db.execute('SELECT date FROM publications WHERE id=?',(short,)).fetchone()
                            require(row and row[0]==raw['publication_date'],'Verified missing-window date correction not reflected')
        accepted=db.execute('SELECT count(*) FROM publications').fetchone()[0]
        people=db.execute('SELECT count(*) FROM people').fetchone()[0]
        eligible=db.execute('SELECT count(*) FROM publications WHERE eligible=1').fetchone()[0]
        evidence=db.execute('SELECT sum(weight) FROM links').fetchone()[0] or 0
        require(accepted==m['validation']['works']==coverage['publications']==db.execute('SELECT count(*) FROM source.works').fetchone()[0],'Publication count mismatch')
        require(people==m['validation']['people']==coverage['researchers']==engine['scope']['indexed'],'Researcher count mismatch')
        require(eligible==coverage['corpus']['eligible']==im['records'],'Eligible/latest count mismatch')
        require(evidence==m['validation']['evidence_rows']==db.execute('SELECT count(*) FROM source.edges').fetchone()[0],'Collaboration evidence mismatch')
        require(not db.execute('SELECT 1 FROM publications WHERE eligible!=(date<=?) LIMIT 1',(m['as_of'],)).fetchone(),'Future date included in eligible research')
        require(not db.execute('SELECT 1 FROM bylines b WHERE NOT EXISTS(SELECT 1 FROM publications p WHERE p.id=b.work) OR NOT EXISTS(SELECT 1 FROM people p WHERE p.id=b.person) LIMIT 1').fetchone(),'Orphan publication/authorship evidence')
        require(not db.execute('SELECT 1 FROM links l WHERE NOT EXISTS(SELECT 1 FROM people p WHERE p.id=l.a) OR NOT EXISTS(SELECT 1 FROM people p WHERE p.id=l.b) LIMIT 1').fetchone(),'Orphan collaboration endpoints')
        require((db.execute('SELECT sum(json_array_length(papers)) FROM links').fetchone()[0] or 0)==evidence,'Collaboration witness length mismatch')
        for pair in engine['connections']+engine['similar']:
            require(not db.execute('SELECT 1 FROM bylines a JOIN bylines b ON b.work=a.work WHERE a.person=? AND b.person=? LIMIT 1',(pair['a']['id'],pair['b']['id'])).fetchone(),'Suggested pair has observed joint work')
        require(db.execute('SELECT count(*) FROM names_fts').fetchone()[0]==db.execute('SELECT count(*) FROM names').fetchone()[0],'Researcher search index incomplete')
    report={'snapshot':snapshot,'checked_at':now(),'passed':True,'accepted':accepted,'researchers':people,'eligible':eligible,'evidence_rows':evidence,'seconds':time.monotonic()-began,
            'projection_sha256':m['database_sha256'],'publication_index_sha256':im['sha256'],'source_fingerprint':{'size':m['source_size'],'mtime_ns':m['source_mtime_ns']},
            'delta_provenance':provenance,'activation_requires_exclusion_approval':bool((m.get('freshness')or{}).get('reviewRequired')),'limits':'Structural/method gate, not manual scientific identity review or public-release legal clearance. No new quarantined delta is accepted automatically.'}
    write_json(target/'update-validation.json',report)
    return report
