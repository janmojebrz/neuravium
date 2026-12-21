"""Bounded recent-publication discovery, NOT a paid OpenAlex change feed.

Every run is an isolated resumable checkpoint. Original databases/caches are read-only.
"""
from contextlib import closing
from datetime import date, timedelta
import json
from pathlib import Path
import sqlite3

from . import VU, VUMC
from .client import PipelineError, digest, encode, now, write_json
from .corpus import SCHEMA, accept, save, state
from .model import affiliation_ids, entity_id, normalize, require, validate
from .pipeline import SELECT

UPDATE_SELECT = SELECT + ',created_date,is_pulled'
LIMITATION = 'Recent publication-date discovery only, not an indexing/change feed. Late-indexed older works, corrections outside the window, disappeared affiliations and deletions/merges may be missed. No creation/update-date filters or sorts, paid endpoints, snapshot downloads or full-corpus sweep.'
DELTA_SCHEMA = '''
CREATE TABLE IF NOT EXISTS state(key TEXT PRIMARY KEY,body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,body TEXT NOT NULL,hash TEXT NOT NULL,reason TEXT);
CREATE TABLE IF NOT EXISTS pages(cursor TEXT PRIMARY KEY,next TEXT,rows INTEGER,count INTEGER,retrieved TEXT);
CREATE TABLE IF NOT EXISTS sources(hash TEXT PRIMARY KEY,body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS window_checks(id TEXT PRIMARY KEY,body TEXT NOT NULL,hash TEXT NOT NULL,reason TEXT);
'''

def configuration(as_of, days, base):
    end = date.fromisoformat(as_of)
    require(end <= date.today(), 'An update cannot claim future source collection')
    require(type(days) is int and 7 <= days <= 180, 'Discovery window must be 7–180 publication days, never a full harvest')
    return {'version':1,'base':base,'from':(end-timedelta(days=days-1)).isoformat(),'through':as_of,'select':UPDATE_SELECT,'scope':'direct-VU, core corpus, recent publication dates; include pulled for separate review'}

def classify(raw):
    require(entity_id(raw.get('id'), 'W') is not None, 'Malformed source ID; page not checkpointed')
    if raw.get('is_pulled'):
        return 'source-marked-pulled: retain in review quarantine'
    if VU not in affiliation_ids(raw):
        return 'direct-VU affiliation not supported by refreshed source'
    try:
        validate(normalize([raw]), 1)
    except PipelineError as exc:
        return str(exc)
    return None

def collect_delta(client, directory, config, *, max_pages=200, progress=None):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(directory/'delta.sqlite3')) as db:
        db.executescript(DELTA_SCHEMA)
        previous=state(db,'config',config)
        if previous!=config and db.execute('SELECT count(*) FROM records').fetchone()[0]==0 and db.execute('SELECT count(*) FROM pages').fetchone()[0]==0:
            # A preflight-only draft is not a source checkpoint. Preserve its config history.
            with db:
                save(db,'empty_config_history',state(db,'empty_config_history',[])+[previous])
                save(db,'config',config)
        require(state(db,'config',config)==config, 'Update configuration/base changed; preserve this run and use a new run ID')
        with db:
            save(db,'config',config)
        if state(db,'phase') in ('collected','needs_review'):
            return delta_status(db)
        basic=config.get('paging')=='basic'
        require(basic or client.key or client.offline, 'Cursor discovery requires an activated free OPENALEX_API_KEY with no prepaid funds. Use documented basic paging for windows under 10,000 records.')
        for _ in range(max_pages):
            cursor = state(db,'cursor','*')
            if client.key and not client.offline:
                client.key_checked = False
                client.check_free_key()
            params = {'filter':f'authorships.institutions.id:{VU},from_publication_date:{config["from"]},to_publication_date:{config["through"]}',
                      'select':UPDATE_SELECT,'sort':'publication_date:desc','per_page':100,'cursor':cursor,'include_pulled':'true'}
            if basic:
                page=1 if cursor=='*' else int(cursor)
                require(page<=100,'Basic paging stops at 10,000 records; use an activated free key for cursor paging')
                params.pop('cursor');params['page']=page
            result = client.get('/works',params)
            rows, meta = result.get('results'),result.get('meta',{})
            require(isinstance(rows,list) and len(rows)<=100 and type(meta.get('count')) is int and not meta.get('timed_out') and (basic or 'next_cursor' in meta),'Invalid discovery page')
            if basic:require(meta['count']<=10000,'Window exceeds official basic paging limit; free key/cursor or a separately bounded window required, never paid fallback')
            nxt = (str(page+1) if page*100<meta['count'] else None) if basic else meta['next_cursor']
            require(nxt is None or isinstance(nxt,str) and nxt!=cursor,'Cursor failed to advance')
            require(nxt is None or not db.execute('SELECT 1 FROM pages WHERE cursor=?',(nxt,)).fetchone(),'Cursor cycle detected')
            with db:
                if state(db,'expected') is None:
                    save(db,'expected',meta['count'])
                for raw in rows:
                    wid=entity_id(raw.get('id'),'W')
                    require(wid is not None,'Invalid discovery ID')
                    authors=raw.get('authorships') or []
                    if raw.get('is_authors_truncated') or len(authors)>=100:
                        raw=client.get('/works/'+wid.rsplit('/',1)[1],{'select':UPDATE_SELECT})
                        require(entity_id(raw.get('id'),'W')==wid,'Merged/mismatched singleton; manual reconciliation required')
                    reason=classify(raw)
                    if not reason and not config['from']<=raw['publication_date']<=config['through']:
                        reason='publication date changed outside the requested window; review required'
                    body=encode(raw).decode()
                    previous=db.execute('SELECT hash FROM records WHERE id=?',(wid,)).fetchone()
                    require(not previous or previous[0]==digest(body.encode()),'Conflicting duplicate within cursor run; preserve evidence and start a new reviewed run')
                    db.execute('INSERT OR IGNORE INTO records VALUES(?,?,?,?)',(wid,body,digest(body.encode()),reason))
                db.execute('INSERT INTO pages VALUES(?,?,?,?,?)',(cursor,nxt,len(rows),meta['count'],now()))
                for reference in client.sources:
                    body=json.dumps(reference,sort_keys=True)
                    db.execute('INSERT OR IGNORE INTO sources VALUES(?,?)',(digest(body.encode()),body))
                save(db,'cursor',nxt)
                count=db.execute('SELECT count(*) FROM records').fetchone()[0]
                stable=db.execute('SELECT min(count)=max(count) FROM pages').fetchone()[0]
                phase='collecting'
                if nxt is None:
                    phase='collected' if stable and count==state(db,'expected') and not db.execute('SELECT 1 FROM records WHERE reason IS NOT NULL LIMIT 1').fetchone() else 'needs_review'
                save(db,'phase',phase)
            client.sources.clear()
            report=delta_status(db)
            write_json(directory/'status.json',report)
            if progress:progress(report)
            if nxt is None:return report
        return delta_status(db)

def delta_status(db):
    return {'state':state(db,'phase','not_started'),'window':state(db,'config'),'records':db.execute('SELECT count(*) FROM records').fetchone()[0],
            'quarantined':db.execute('SELECT count(*) FROM records WHERE reason IS NOT NULL').fetchone()[0],
            'expected':state(db,'expected'),'pages':db.execute('SELECT count(*) FROM pages').fetchone()[0],
            'lastRetrieved':db.execute('SELECT max(retrieved) FROM pages').fetchone()[0], 'limitations':LIMITATION,'activated':False}

def verify_delta_provenance(directory):
    """Match each retained selected work body to a checksummed page/singleton.

    Reconstructs lineage from existing private caches only, without an API request.
    """
    directory=Path(directory).resolve();cache=directory/'openalex'
    with closing(sqlite3.connect((directory/'delta.sqlite3').as_uri()+'?mode=ro',uri=True)) as db:
        records=dict(db.execute('SELECT id,hash FROM records'))
        if db.execute("SELECT 1 FROM sqlite_master WHERE name='window_checks'").fetchone():records.update(dict(db.execute('SELECT id,hash FROM window_checks')))
        references=[json.loads(r[0]) for r in db.execute('SELECT body FROM sources')]
    matched={}
    for reference in references:
        origin=Path(reference.get('cache_root',cache)).resolve()
        require(origin==cache or origin.is_relative_to(directory.parents[1]),'Source cache root escaped project raw data')
        file=(origin/reference['cache_file']).resolve()
        require(file.is_relative_to(origin),'Source reference escaped its run cache')
        envelope=json.loads(file.read_text());response=envelope['response']
        require(digest(encode(response))==reference['response_sha256']==envelope['response_sha256'],'Cached update source hash mismatch')
        rows=response.get('results',[]) if 'results' in response else [response]
        for raw in rows:
            wid=raw.get('id')
            if wid in records and digest(encode(raw))==records[wid]:
                matched.setdefault(wid,[]).append({k:reference[k] for k in ('cache_file','response_sha256','retrieved_at','url')})
    require(set(matched)==set(records),'Update records lack exact retained source evidence')
    result={'records':len(records),'verified_records':len(matched),'source_envelopes':len(references),'links':matched,'network_requests':0}
    write_json(directory/'record-provenance.json',result)
    return {k:v for k,v in result.items() if k!='links'}

def check_missing_window(client,directory,application,config):
    """Targeted verification of known recent IDs missing from a list, not a whole-ID sweep."""
    directory=Path(directory)
    with closing(sqlite3.connect(directory/'delta.sqlite3')) as db, closing(sqlite3.connect(Path(application).resolve().as_uri()+'?mode=ro',uri=True)) as app:
        db.executescript(DELTA_SCHEMA)
        require(state(db,'phase')=='collected','Complete discovery before missing-ID checks')
        ids={r[0] for r in db.execute('SELECT id FROM records')}
        missing=[r[0] for r in app.execute('SELECT id FROM publications WHERE eligible=1 AND date BETWEEN ? AND ?',(config['from'],config['through'])) if 'https://openalex.org/'+r[0] not in ids]
        require(len(missing)<=100,'Unexpectedly large missing-window set; stop for review, never expand to a full ID sweep')
        for short in missing:
            wid='https://openalex.org/'+short
            if db.execute('SELECT 1 FROM window_checks WHERE id=?',(wid,)).fetchone():continue
            raw=client.get('/works/'+short,{'select':UPDATE_SELECT})
            require(entity_id(raw.get('id'),'W')==wid,'Missing-ID merge requires manual identity review')
            body=encode(raw).decode();reason=classify(raw)
            with db:
                db.execute('INSERT INTO window_checks VALUES(?,?,?,?)',(wid,body,digest(body.encode()),reason))
                for ref in client.sources:
                    ref={**ref,'cache_root':str(client.cache.resolve())};text=json.dumps(ref,sort_keys=True)
                    db.execute('INSERT OR IGNORE INTO sources VALUES(?,?)',(digest(text.encode()),text))
            client.sources.clear()
        result={'checked_missing_ids':len(missing),'exclusions':[{'id':wid,'reason':reason} for wid,reason in db.execute('SELECT id,reason FROM window_checks WHERE reason IS NOT NULL')],
                'accepted_metadata_corrections':[r[0] for r in db.execute('SELECT id FROM window_checks WHERE reason IS NULL')], 'requires_exclusion_approval':bool(db.execute('SELECT 1 FROM window_checks WHERE reason IS NOT NULL').fetchone())}
        write_json(directory/'window-reconciliation.json',result)
        return result

def materialize(directory, source, cache_root, *, target_name='source.sqlite3', prepare_exclusions=False):
    """SQLite recovery fork + changed-work postings only; never mutate the parent.

    Historical name/ORCID aliases remain evidence unions, not certified current identity.
    """
    directory,source,cache_root=Path(directory),Path(source).resolve(),Path(cache_root)
    require(target_name in ('source.sqlite3','reconciled-source.sqlite3'),'Invalid recovery-fork name')
    target=directory/target_name;suffix='' if target_name=='source.sqlite3' else '_reconciled'
    with closing(sqlite3.connect(directory/'delta.sqlite3')) as delta:
        require(state(delta,'phase')=='collected','Partial, drifting or quarantined discovery cannot be materialized/activated')
        before=source.stat()
        fingerprint={'path':str(source),'size':before.st_size,'mtime_ns':before.st_mtime_ns}
        require(state(delta,'source_fingerprint'+suffix,fingerprint)==fingerprint,'Parent source changed; keep checkpoint and review')
        with delta:save(delta,'source_fingerprint'+suffix,fingerprint)
        if not state(delta,'fork_complete'+suffix,False):
            with closing(sqlite3.connect(source.as_uri()+'?mode=ro',uri=True)) as parent, closing(sqlite3.connect(target)) as fork:
                parent.backup(fork)
            with delta:save(delta,'fork_complete'+suffix,True)
        with closing(sqlite3.connect(target)) as db:
            db.executescript('''CREATE TABLE IF NOT EXISTS work_freshness(id TEXT PRIMARY KEY,created TEXT,updated TEXT,observed TEXT,verified TEXT);
            CREATE TABLE IF NOT EXISTS update_audit(run TEXT,work TEXT,before_hash TEXT,after_hash TEXT,at TEXT,PRIMARY KEY(run,work));
            CREATE TABLE IF NOT EXISTS affected_people(run TEXT,id TEXT,PRIMARY KEY(run,id));
            CREATE INDEX IF NOT EXISTS edges_work ON edges(work,source,target);''')
            run=directory.name
            impact_run=run+suffix
            checked=bool(delta.execute("SELECT 1 FROM sqlite_master WHERE name='window_checks'").fetchone())
            query='SELECT * FROM records'+(' UNION ALL SELECT * FROM window_checks' if checked else '')+' ORDER BY id'
            for wid,rawbody,hashed,reason in delta.execute(query):
                require(digest(rawbody.encode())==hashed and (reason is None or prepare_exclusions),'Delta checksum/review failure')
                if db.execute('SELECT 1 FROM update_audit WHERE run=? AND work=?',(run,wid)).fetchone():continue
                raw=json.loads(rawbody);normalized=normalize([raw]) if reason is None else None
                old=db.execute('SELECT hash FROM works WHERE id=?',(wid,)).fetchone()
                was_rejected=bool(db.execute('SELECT 1 FROM rejected WHERE id=?',(wid,)).fetchone())
                with db:
                    oldpeople=[r[0] for r in db.execute('SELECT person FROM bylines WHERE work=?',(wid,))]
                    # Only replace regenerable postings in this NEW fork. Parent/checkpoint evidence remains immutable.
                    for table,column in [('bylines','work'),('edges','work'),('topics','work'),('works','id'),('rejected','id')]:
                        db.execute(f'DELETE FROM {table} WHERE {column}=?',(wid,))
                    if reason:db.execute('INSERT INTO rejected VALUES(?,?)',(wid,'Verified refreshed source: '+reason))
                    else:accept(db,raw)
                    after=db.execute('SELECT hash FROM works WHERE id=?',(wid,)).fetchone()
                    require(after is not None or reason is not None,'Accepted delta failed normalization')
                    source_ids=({r['id'] for r in normalized['researchers']} if normalized else {entity_id((a.get('author')or{}).get('id'),'A') for a in raw.get('authorships',[])})
                    ids=set(oldpeople)|{aid for aid in source_ids if aid}
                    db.executemany('INSERT OR IGNORE INTO affected_people VALUES(?,?)',[(impact_run,aid) for aid in ids])
                    stamp=db.execute('SELECT observed FROM work_freshness WHERE id=?',(wid,)).fetchone()
                    observed=stamp[0] if stamp else (None if old or was_rejected else delta_status(delta)['lastRetrieved'])
                    db.execute('INSERT OR REPLACE INTO work_freshness VALUES(?,?,?,?,?)',(wid,raw.get('created_date'),raw.get('updated_date'),observed,delta_status(delta)['lastRetrieved']))
                    db.execute('INSERT INTO update_audit VALUES(?,?,?,?,?)',(run,wid,old[0] if old else None,after[0] if after else None,now()))
                    # Refreshed source topic/institution names/country codes supersede dehydrated old labels.
                    if normalized:
                        for kind in ('institutions','topics'):
                            for entity in normalized[kind]:db.execute('INSERT OR REPLACE INTO entities VALUES(?,?,?)',(entity['id'],kind,json.dumps(entity)))
            # Recompute affected unions from retained current bylines, so removed VU evidence cannot linger.
            affected={r[0] for r in db.execute('SELECT id FROM affected_people WHERE run=?',(impact_run,))}
            flags={aid:[0,0,0] for aid in affected}
            for body, in db.execute('SELECT body FROM works WHERE id IN (SELECT b.work FROM bylines b JOIN affected_people a ON a.id=b.person WHERE a.run=?)',(impact_run,)):
                for author in json.loads(body)['authorships']:
                    aid=author['researcher_id']
                    if aid in flags:
                        institutions=set(author['institution_ids'])
                        for i,value in enumerate((VU in institutions,VUMC in institutions,bool(institutions-{VU,VUMC}))):flags[aid][i]|=int(value)
            with db:
                for aid,values in flags.items():
                    if db.execute('SELECT 1 FROM bylines WHERE person=? LIMIT 1',(aid,)).fetchone():
                        db.execute('UPDATE people SET vu=?,vumc=?,external=? WHERE id=?',(*values,aid))
                    else:
                        # Prune only derived orphan index rows in the new fork, never source history.
                        for table,column in [('people','id'),('names','id'),('names_fts','id'),('orcids','id')]:db.execute(f'DELETE FROM {table} WHERE {column}=?',(aid,))
                for body, in delta.execute('SELECT body FROM sources'):
                    ref=json.loads(body);ref.setdefault('cache_root',str(cache_root.resolve()))
                    text=json.dumps(ref,sort_keys=True);db.execute('INSERT OR IGNORE INTO sources VALUES(?,?)',(digest(text.encode()),text))
                for cursor,nxt,rows,count,retrieved in delta.execute('SELECT * FROM pages'):
                    db.execute('INSERT OR IGNORE INTO pages VALUES(?,?,?,?)',(run+':'+cursor,nxt,rows,retrieved))
            require(db.execute('PRAGMA quick_check').fetchone()[0]=='ok','Updated source integrity failure')
            require(not db.execute('SELECT 1 FROM bylines b WHERE NOT EXISTS(SELECT 1 FROM works w WHERE w.id=b.work) OR NOT EXISTS(SELECT 1 FROM people p WHERE p.id=b.person) LIMIT 1').fetchone(),'Orphan update evidence')
            result={'works':db.execute('SELECT count(*) FROM works').fetchone()[0],'people':db.execute('SELECT count(*) FROM people').fetchone()[0],
                    'evidence_rows':db.execute('SELECT count(*) FROM edges').fetchone()[0],'changed_work_records':delta_status(delta)['records']+(delta.execute('SELECT count(*) FROM window_checks').fetchone()[0] if checked else 0),
                    'new_work_records':db.execute('SELECT count(*) FROM update_audit WHERE run=? AND before_hash IS NULL',(run,)).fetchone()[0],
                    'affected_researcher_ids':len(affected),'quick_check':'ok','source':str(target),'parent_unchanged':source.stat().st_size==before.st_size and source.stat().st_mtime_ns==before.st_mtime_ns}
            require(result['parent_unchanged'],'Parent source changed during fork update')
            write_json(directory/('materialization'+suffix+'.json'),result)
            with delta:save(delta,'materialized'+suffix,result)
            return result
