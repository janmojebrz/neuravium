"""Offline immutable application projection; source corpus is attached read-only."""
from collections import Counter, defaultdict
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3
import time

from . import VU, VUMC
from .client import digest, now, write_json
from .model import require

PREFIX = 'https://openalex.org/'
def short(value): return value.removeprefix(PREFIX)
def dumps(value): return json.dumps(value,ensure_ascii=False,separators=(',',':'))
def file_hash(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for chunk in iter(lambda:f.read(4*1024*1024),b''):h.update(chunk)
    return h.hexdigest()

def build(root, as_of='2026-12-05', *, source=None, freshness=None):
    started=time.monotonic(); root=Path(root).resolve()
    audit=json.loads((root/'docs/CORPUS_RECONCILIATION.json').read_text())
    require(audit['audit']['structurally_valid'] and not audit['source_accounting']['errors'],'Reconciliation audit must pass')
    source=Path(source).resolve() if source else root/'data/raw/full-corpus/corpus.sqlite3'
    require(source.is_relative_to(root.resolve()/'data/raw'), 'Source must remain inside project raw data')
    source_before=source.stat()
    snapshot='corpus-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    target=root/'data/processed'/snapshot;target.mkdir()
    db=sqlite3.connect(target/'app.sqlite3',uri=True)
    db.execute('PRAGMA cache_size=-65536');db.execute('PRAGMA temp_store=FILE')
    db.execute('ATTACH DATABASE ? AS src',(source.as_uri()+'?mode=ro',))
    db.executescript('''
    CREATE TABLE publications(id TEXT PRIMARY KEY,date TEXT,year INTEGER,field TEXT,primary_topic TEXT,eligible INTEGER,body TEXT,atlas TEXT);
    CREATE TABLE publication_metadata(id TEXT PRIMARY KEY,type TEXT,source_created TEXT,source_updated TEXT,observed TEXT,verified TEXT);
    CREATE INDEX pub_field ON publications(field,eligible,date,id); CREATE INDEX pub_year ON publications(year,field,eligible,id);
    CREATE TABLE person_inst(person TEXT,institution TEXT,PRIMARY KEY(person,institution));
    CREATE TABLE work_inst(work TEXT,institution TEXT,PRIMARY KEY(work,institution)); CREATE INDEX inst_work ON work_inst(institution,work);
    CREATE TABLE country_work(country TEXT,work TEXT,PRIMARY KEY(country,work));
    CREATE TABLE people(id TEXT PRIMARY KEY,name TEXT,affiliation TEXT,field TEXT,workcount INTEGER,degree INTEGER DEFAULT 0,strength INTEGER DEFAULT 0,flagged INTEGER DEFAULT 0,body TEXT);
    CREATE TABLE names(id TEXT,name TEXT,PRIMARY KEY(id,name)); CREATE VIRTUAL TABLE names_fts USING fts5(id UNINDEXED,name,tokenize='unicode61 remove_diacritics 2');
    CREATE TABLE orcids(id TEXT,orcid TEXT,PRIMARY KEY(id,orcid)); CREATE INDEX orcid_id ON orcids(orcid,id);
    CREATE TABLE bylines(person TEXT,work TEXT,vu INTEGER,vumc INTEGER,PRIMARY KEY(person,work)); CREATE INDEX work_people ON bylines(work,person);
    CREATE TABLE topic_work(topic TEXT,work TEXT,PRIMARY KEY(topic,work)); CREATE INDEX work_topics ON topic_work(work,topic);
    CREATE TABLE entity(id TEXT PRIMARY KEY,kind TEXT,body TEXT);
    CREATE TABLE field_pair(a TEXT,b TEXT,work TEXT,PRIMARY KEY(a,b,work)); CREATE INDEX pair_work ON field_pair(work,a,b);
    CREATE TABLE metadata(key TEXT PRIMARY KEY,body TEXT);
    ''')
    topics={};institutions={};groups={}
    for eid,kind,body in db.execute('SELECT id,kind,body FROM src.entities'):
        v=json.loads(body);sid=short(eid)
        db.execute('INSERT INTO entity VALUES(?,?,?)',(sid,kind,body))
        if kind=='topics':
            field=v.get('field') or {};topics[sid]={'name':v.get('display_name') or sid,'field':field.get('id','unclassified'),'domain':(v.get('domain') or {}).get('display_name','Unclassified')}
            if field.get('id'):groups[field['id']]=field['display_name']
        else:institutions[sid]=v
    groups['unclassified']='Unclassified'
    quality=Counter();future=[]
    has_freshness=bool(db.execute("SELECT 1 FROM src.sqlite_master WHERE name='work_freshness'").fetchone())
    for n,(wid,body,hashed) in enumerate(db.execute('SELECT id,body,hash FROM src.works')):
        require(digest(body.encode())==hashed,'Source work checksum mismatch')
        w=json.loads(body);wid=short(wid);topic_ids=[short(t['topic_id']) for t in w['topics']];primary=short(w['primary_topic_id']) if w['primary_topic_id'] else None
        field=topics.get(primary,{}).get('field','unclassified');eligible=int(w['publication_date']<=as_of)
        ids=sorted({short(a['researcher_id']) for a in w['authorships'] if a['researcher_id']});omitted=len(ids)>100
        p={'id':wid,'title':w['title'],'date':w['publication_date'],'doi':w['doi'],'citations':w['cited_by_count'],'topics':topic_ids,'researchers':ids,'pairwiseOmitted':omitted,'future':not bool(eligible)}
        ap={k:p[k] for k in ['id','title','date','doi','citations','topics']};ap.update(primaryTopic=primary,field=field,future=not bool(eligible))
        stamp=db.execute('SELECT created,updated,observed,verified FROM src.work_freshness WHERE id=?',(w['id'],)).fetchone() if has_freshness else None
        db.execute('INSERT INTO publication_metadata VALUES(?,?,?,?,?,?)',(wid,w['type'],*(stamp or (None,w.get('updated_date'),None,None))))
        db.execute('INSERT INTO publications VALUES(?,?,?,?,?,?,?,?)',(wid,p['date'],w['publication_year'],field,primary,eligible,dumps(p),dumps(ap)))
        inst=set();personinst=set()
        for a in w['authorships']:
            inst.update(short(i) for i in a['institution_ids'])
            if a['researcher_id']:personinst.update((short(a['researcher_id']),short(i)) for i in a['institution_ids'])
            else:quality['unresolved']+=1
        db.executemany('INSERT OR IGNORE INTO person_inst VALUES(?,?)',personinst)
        db.executemany('INSERT INTO work_inst VALUES(?,?)',[(wid,i) for i in inst])
        if eligible:
            countries={institutions[i].get('country_code') for i in inst if institutions[i].get('country_code')}
            db.executemany('INSERT INTO country_work VALUES(?,?)',[(c,wid) for c in countries])
        db.executemany('INSERT INTO topic_work VALUES(?,?)',[(t,wid) for t in topic_ids])
        quality['omitted']+=omitted
        if not eligible:future.append(ap)
        if n and n%25000==0:db.commit();print('Projected source works',n,flush=True)
    db.commit()
    print('Building global person and coauthorship indexes',flush=True)
    offset=len(PREFIX)+1
    db.executescript(f'''
    INSERT INTO bylines SELECT substr(person,{offset}),substr(work,{offset}),vu,vumc FROM src.bylines;
    INSERT INTO names SELECT substr(id,{offset}),name FROM src.names;
    INSERT INTO names_fts SELECT id,name FROM names;
    INSERT INTO orcids SELECT substr(id,{offset}),orcid FROM src.orcids;
    INSERT INTO people(id,name,affiliation,field,workcount)
      SELECT substr(p.id,{offset}),(SELECT min(name) FROM src.names n WHERE n.id=p.id),
      CASE WHEN p.vu=1 THEN 'vu' WHEN p.vumc=1 THEN 'vumc' WHEN p.external=1 THEN 'external' ELSE 'unknown' END,'unclassified',count(b.work)
      FROM src.people p JOIN src.bylines b ON b.person=p.id GROUP BY p.id;
    CREATE TABLE person_field AS SELECT b.person,p.field,count(*) n FROM bylines b JOIN publications p ON p.id=b.work WHERE p.eligible=1 AND p.field!='unclassified' GROUP BY b.person,p.field;
    CREATE INDEX person_field_id ON person_field(person,n DESC,field);
    UPDATE people SET field=coalesce((SELECT field FROM person_field f WHERE f.person=people.id ORDER BY n DESC,field LIMIT 1),'unclassified');
    CREATE TABLE links(a TEXT,b TEXT,weight INTEGER,papers TEXT,PRIMARY KEY(a,b));
    INSERT INTO links SELECT substr(source,{offset}),substr(target,{offset}),count(*),json_group_array(substr(work,{offset})) FROM src.edges GROUP BY source,target;
    CREATE INDEX links_b ON links(b,a);
    CREATE TABLE degrees AS SELECT id,count(*) degree,sum(weight) strength FROM (SELECT a id,weight FROM links UNION ALL SELECT b id,weight FROM links) GROUP BY id;
    CREATE UNIQUE INDEX degrees_id ON degrees(id);
    UPDATE people SET degree=(SELECT degree FROM degrees WHERE degrees.id=people.id),strength=(SELECT strength FROM degrees WHERE degrees.id=people.id);
    UPDATE people SET degree=coalesce(degree,0),strength=coalesce(strength,0);
    CREATE INDEX rank_all ON people((affiliation='vu') DESC,strength DESC,degree DESC,workcount DESC,id);
    CREATE INDEX rank_aff ON people(affiliation,strength DESC,degree DESC,workcount DESC,id);
    CREATE INDEX rank_field ON people(field,affiliation,strength DESC,degree DESC,workcount DESC,id);
    UPDATE people SET flagged=1 WHERE id IN (SELECT id FROM orcids WHERE orcid IN (SELECT orcid FROM orcids GROUP BY orcid HAVING count(*)>1));
    CREATE TABLE person_topic AS SELECT b.person,t.topic,count(*) n FROM bylines b JOIN topic_work t ON t.work=b.work JOIN publications p ON p.id=b.work WHERE p.eligible=1 GROUP BY b.person,t.topic;
    CREATE UNIQUE INDEX person_topic_id ON person_topic(person,topic); CREATE INDEX topic_person ON person_topic(topic,person);
    ''')
    db.commit()
    # Assemble one researcher at a time; full identity/evidence stays on disk.
    for n,(aid,name,aff,field,nworks,degree,strength,flagged,_) in enumerate(db.execute('SELECT * FROM people')):
        works=[r[0] for r in db.execute('SELECT work FROM bylines WHERE person=? ORDER BY work',(aid,))]
        inst=[r[0] for r in db.execute('SELECT institution FROM person_inst WHERE person=? ORDER BY institution',(aid,))]
        names=[r[0] for r in db.execute('SELECT name FROM names WHERE id=? ORDER BY name',(aid,))]
        orcids=[r[0] for r in db.execute('SELECT orcid FROM orcids WHERE id=? ORDER BY orcid',(aid,))]
        record={'id':aid,'name':name or 'Unnamed researcher','names':names,'affiliation':aff,'group':field,'publications':works,'institutions':inst,'orcids':orcids,'connections':degree,'strength':strength}
        db.execute('UPDATE people SET body=? WHERE id=?',(dumps(record),aid))
        if n and n%100000==0:db.commit();print('Projected identities',n,flush=True)
    db.commit()
    print('Aggregating full-corpus scientific field pairs',flush=True)
    # No individual-to-individual consortium clique expansion: just <=27 field labels/work.
    for wid, in db.execute('SELECT id FROM publications WHERE eligible=1'):
        fieldcounts=dict(db.execute("SELECT r.field,count(*) FROM bylines b JOIN people r ON r.id=b.person WHERE b.work=? AND r.field!='unclassified' GROUP BY r.field",(wid,)))
        fs=sorted(fieldcounts)
        db.executemany('INSERT INTO field_pair VALUES(?,?,?)',[(a,b,wid) for i,a in enumerate(fs) for b in fs[i:] if a!=b or fieldcounts[a]>=2])
    db.commit()
    atlas,coverage=overview(db,snapshot,as_of,groups,topics,institutions,quality,future,root)
    from .application_intelligence import intelligence
    engine=intelligence(db,atlas,coverage,topics,as_of)
    for k,v in [('coverage',coverage),('groups',[{'id':fid,'name':name,'color':'#7a8494','count':db.execute('SELECT count(*) FROM people WHERE field=?',(fid,)).fetchone()[0]} for fid,name in groups.items()]),('atlas',atlas),('intelligence',engine)]:
        db.execute('INSERT INTO metadata VALUES(?,?)',(k,dumps(v)))
    checks={'works':db.execute('SELECT count(*) FROM publications').fetchone()[0],'people':db.execute('SELECT count(*) FROM people').fetchone()[0], 'evidence_rows':db.execute('SELECT coalesce(sum(weight),0) FROM links').fetchone()[0], 'quick_check':db.execute('PRAGMA quick_check').fetchone()[0]}
    expected={'works':db.execute('SELECT count(*) FROM src.works').fetchone()[0],'people':db.execute('SELECT count(*) FROM src.people').fetchone()[0],'evidence_rows':db.execute('SELECT count(*) FROM src.edges').fetchone()[0],'quick_check':'ok'}
    require(checks==expected and checks['works']>0,'Projection counts/integrity mismatch')
    quarantine=db.execute('SELECT count(*) FROM src.rejected').fetchone()[0]
    if freshness:
        db.execute('INSERT INTO metadata VALUES(?,?)',('freshness',dumps(freshness)))
    db.commit();db.close()
    require((source.stat().st_size,source.stat().st_mtime_ns)==(source_before.st_size,source_before.st_mtime_ns),'Source changed during build')
    manifest={'format':'corpus-app-2','snapshot':snapshot,'built_at':now(),'as_of':as_of,'fallback':'expansion-20261205T034639386550Z','source_database':str(source.relative_to(root)),'source_size':source.stat().st_size,'source_mtime_ns':source.stat().st_mtime_ns,'database_sha256':file_hash(target/'app.sqlite3'),'validation':checks,'quarantine':quarantine,'freshness':freshness,'future':future,'build_seconds':time.monotonic()-started,'activated':False}
    write_json(target/'manifest.json',manifest);print(dumps(manifest),flush=True)
    return target


def overview(db,snapshot,as_of,groups,topics,institutions,quality,future,root):
    counts=dict(db.execute('SELECT affiliation,count(*) FROM people GROUP BY affiliation'))
    institution_count=len(institutions);topic_count=len(topics)
    accepted=db.execute('SELECT count(*) FROM publications').fetchone()[0];eligible=db.execute('SELECT count(*) FROM publications WHERE eligible=1').fetchone()[0]
    population=db.execute('SELECT count(*) FROM people').fetchone()[0];quarantined=db.execute('SELECT count(*) FROM src.rejected').fetchone()[0]
    evidence=db.execute('SELECT count(*) FROM src.edges').fetchone()[0]
    coverage={'publications':accepted,'researchers':population,'links':db.execute('SELECT count(*) FROM links').fetchone()[0],'institutions':institution_count,'topics':topic_count,'vu':counts.get('vu',0),'vumc':counts.get('vumc',0),'external':counts.get('external',0),'unknown':counts.get('unknown',0),'omitted':quality['omitted'],'unresolved':quality['unresolved'],'from':db.execute('SELECT min(date) FROM publications').fetchone()[0],'to':db.execute('SELECT max(date) FROM publications WHERE eligible=1').fetchone()[0],'retrieved':db.execute("SELECT max(retrieved) FROM src.pages").fetchone()[0],'manualReview':'pending','corpus':{'accepted':accepted,'eligible':eligible,'quarantined':quarantined,'future':len(future),'asOf':as_of,'evidenceRows':evidence,'harvested':accepted+quarantined,'source':'OpenAlex direct VU; all indexed work types','futurePublications':future}}
    fields=[]
    for fid,count in db.execute('SELECT field,count(*) FROM publications WHERE eligible=1 GROUP BY field ORDER BY count(*) DESC,field'):
        ts=[]
        for tid,n in db.execute('SELECT primary_topic,count(*) FROM publications WHERE field=? AND eligible=1 AND primary_topic IS NOT NULL GROUP BY primary_topic ORDER BY count(*) DESC,primary_topic',(fid,)):
            ts.append({'id':tid,'name':topics[tid]['name'],'count':n,'x':0,'y':0,'radius':0})
        people=[]
        for aid,name,n in db.execute("SELECT id,name,workcount FROM people WHERE field=? AND affiliation='vu' ORDER BY workcount DESC,id LIMIT 30",(fid,)):
            people.append({'id':aid,'name':name,'field':fid,'publications':n,'affiliation':'vu'})
        fields.append({'id':fid,'name':groups[fid],'short':groups[fid],'domain':topics.get(ts[0]['id'],{}).get('domain','Unclassified') if ts else 'Unclassified','color':'#7a8494','count':count,'researchers':db.execute("SELECT count(*) FROM people WHERE field=? AND affiliation='vu'",(fid,)).fetchone()[0],'x':0,'y':0,'radius':0,'papers':[],'people':people,'topics':ts})
    pairs=[{'a':a,'b':b,'count':n,'papers':[]} for a,b,n in db.execute('SELECT a,b,count(*) FROM field_pair GROUP BY a,b')]
    dates=defaultdict(dict)
    for y,f,n in db.execute('SELECT year,field,count(*) FROM publications WHERE eligible=1 GROUP BY year,field'):dates[y][f]=n
    first=int(coverage['from'][:4]);last=int(coverage['to'][:4]);days=[{'date':f'{y}-01-01','counts':dates[y],'total':sum(dates[y].values())} for y in range(first,last+1)]
    ref=json.loads((root/'data/reference/institution_locations.json').read_text());locations=[]
    for loc in ref['locations']:
        if loc['id'] in institutions and institutions[loc['id']]['display_name']==loc['name'] and institutions[loc['id']].get('country_code')==loc['country']:
            count=db.execute('SELECT count(*) FROM work_inst i JOIN publications p ON p.id=i.work WHERE i.institution=? AND p.eligible=1',(loc['id'],)).fetchone()[0]
            if count:locations.append({**loc,'count':count,'papers':[]})
    countries=[]
    for country,n in db.execute('SELECT country,count(*) FROM country_work GROUP BY country ORDER BY count(*) DESC,country'):
        countries.append({'code':country,'name':country,'count':n,'institutions':sum(i.get('country_code')==country for i in institutions.values()),'papers':[]})
    atlas={'snapshot':snapshot,'resolution':'year','fields':fields,'papers':[],'collaborations':pairs,'topics':{t:v['name'] for t,v in topics.items()},'days':days,'discovery':{'suggestions':[],'eligibleResearchers':0,'candidateTopics':0,'method':'See the full-corpus intelligence methods'},'geography':{'locations':locations,'countries':countries,'institutionCount':institution_count,'internationalCount':sum(bool(i.get('country_code')) and i['country_code']!='US' for i in institutions.values()),'unmapped':institution_count-len(locations),'unknownCountry':sum(not i.get('country_code') for i in institutions.values()),'verifiedOn':ref['verified_on']},'coverage':{'publications':eligible,'researchers':population,'vu':counts.get('vu',0),'from':coverage['from'],'to':coverage['to'],'retrieved':coverage['retrieved'],'omitted':quality['omitted'],'review':'pending','corpus':coverage['corpus']}}
    return atlas,coverage
