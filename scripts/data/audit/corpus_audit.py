"""Offline read-only corpus audit. Writes a report, never activates/rewrites source data."""
import argparse
from collections import Counter, defaultdict
from contextlib import closing
from datetime import date
import hashlib
from itertools import combinations
import json
from pathlib import Path
import sqlite3
import sys
import time

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts/data'))
from vandy_pipeline import VU, VUMC
from vandy_pipeline.client import digest, now, write_json

MOD = 1 << 256
class Fingerprint:
    """Count plus commutative SHA-256 multiset fingerprint; not a malicious-tamper proof."""
    def __init__(self): self.count, self.total = 0, 0
    def add(self, row):
        self.count += 1
        self.total = (self.total + int.from_bytes(hashlib.sha256(json.dumps(list(row), separators=(',', ':')).encode()).digest(), 'big')) % MOD
    def result(self): return {'count': self.count, 'sha256_sum_mod_2_256': f'{self.total:064x}'}

def audit(database, as_of):
    began = time.monotonic()
    with closing(sqlite3.connect(f'file:{database}?mode=ro', uri=True)) as db:
        db.execute('PRAGMA query_only=ON')
        integrity = [r[0] for r in db.execute('PRAGMA integrity_check')]
        state = {k: json.loads(v) for k,v in db.execute('SELECT key,body FROM state') if k != 'institutions'}
        counts = {t:db.execute(f'SELECT count(*) FROM {t}').fetchone()[0] for t in ['works','people','bylines','topics','edges','rejected','pages']}
        entities = {r[0] for r in db.execute('SELECT id FROM entities')}
        expected = {t:Fingerprint() for t in ['bylines','topics','edges']}
        flags = defaultdict(lambda:[0,0,0]); errors=Counter(); quality=Counter(); future=[]
        for n,(wid,stored_date,year,kind,body,hashed) in enumerate(db.execute('SELECT id,date,year,type,body,hash FROM works')):
            w=json.loads(body)
            if digest(body.encode())!=hashed:errors['work_hash']+=1
            if (w['id'],w['publication_date'],w['publication_year'],w['type'])!=(wid,stored_date,year,kind):errors['column_body_disagreement']+=1
            try:
                d=date.fromisoformat(stored_date)
                if d.year!=year:errors['year_date_disagreement']+=1
            except (ValueError,TypeError):errors['invalid_accepted_date']+=1;continue
            if stored_date>as_of:future.append({'id':wid,'date':stored_date,'title':w['title'],'doi':w['doi']})
            byauthor=defaultdict(set); allinst=set()
            for a in w['authorships']:
                inst=set(a['institution_ids']);allinst.update(inst)
                if a['researcher_id']:byauthor[a['researcher_id']].update(inst)
                else:quality['unresolved_authorships']+=1
            if VU not in allinst:errors['missing_direct_vu']+=1
            if bool(VUMC in allinst)!=bool(w['has_vumc_affiliation']):errors['vumc_work_flag']+=1
            if allinst-entities:errors['unresolved_institution_fk']+=1
            for aid,inst in byauthor.items():
                vu,vm,external=int(VU in inst),int(VUMC in inst),int(bool(inst-{VU,VUMC}))
                expected['bylines'].add((wid,aid,vu,vm))
                for i,v in enumerate((vu,vm,external)):flags[aid][i]=max(flags[aid][i],v)
            authors=sorted(byauthor)
            if len(authors)>100:quality['consortium_pairwise_omissions']+=1
            else:
                for a,b in combinations(authors,2):expected['edges'].add((a,b,wid))
            for t in w['topics']:
                expected['topics'].add((wid,t['topic_id']))
                if t['topic_id'] not in entities:errors['unresolved_topic_fk']+=1
            if not w['title']:quality['untitled_works']+=1
            if not w['topics']:quality['unclassified_topic_works']+=1
            if n and n%25000==0:print('Audited work bodies',n,flush=True)
        for aid,vu,vm,ex in db.execute('SELECT id,vu,vumc,external FROM people'):
            if flags.pop(aid,None)!=[vu,vm,ex]:errors['person_affiliation_union']+=1
        errors['missing_people']=len(flags)
        observed={}
        for table,cols in [('bylines','work,person,vu,vumc'),('topics','work,topic'),('edges','source,target,work')]:
            f=Fingerprint()
            for row in db.execute(f'SELECT {cols} FROM {table}'):f.add(row)
            observed[table]=f.result()
            if f.result()!=expected[table].result():errors[table+'_evidence_multiset']+=1
            print('Audited evidence',table,f.count,flush=True)
        for table in ['names','orcids']:
            errors[table+'_orphan_person']=db.execute(f'SELECT count(*) FROM {table} x WHERE NOT EXISTS(SELECT 1 FROM people p WHERE p.id=x.id)').fetchone()[0]
        names=db.execute('SELECT count(*) FROM names').fetchone()[0]
        fts=db.execute('SELECT count(*) FROM names_fts').fetchone()[0]
        if names!=fts:errors['fts_name_count']+=1
        affiliations=dict(zip(['vu','vumc_without_vu','external_without_vu_vumc','unknown'],db.execute('SELECT sum(vu),sum(vu=0 AND vumc=1),sum(vu=0 AND vumc=0 AND external=1),sum(vu=0 AND vumc=0 AND external=0) FROM people').fetchone()))
        pages=db.execute('SELECT count(*),sum(rows),sum(next IS NULL) FROM pages').fetchone()
        rejected=[dict(zip(['id','reason'],r)) for r in db.execute('SELECT id,reason FROM rejected ORDER BY id')]
        overlap=db.execute('SELECT count(*) FROM rejected r JOIN works w ON w.id=r.id').fetchone()[0]
        accounting=counts['works']+counts['rejected']==state['expected']==state['latest_source_count']==pages[1] and pages[2]==1 and state['cursor'] is None and not overlap
        orcid_conflicts=db.execute('SELECT count(*) FROM (SELECT orcid FROM orcids GROUP BY orcid HAVING count(*)>1)').fetchone()[0]
        return {'audited_at':now(),'as_of':as_of,'database_read_only':True,'integrity_check':integrity,'counts':counts,'affiliations':affiliations,'quality':dict(quality),'orcid_conflict_groups':orcid_conflicts,'future_dated':future,'rejected':rejected,'page_accounting':{'pages':pages[0],'source_rows':pages[1],'terminal_pages':pages[2],'accepted_rejected_disjoint':not overlap,'balances':accounting},'state':state,'evidence_fingerprints':observed,'expected_fingerprints':{k:v.result() for k,v in expected.items()},'errors':{k:v for k,v in errors.items() if v},'structurally_valid':integrity==['ok'] and accounting and not any(errors.values()),'elapsed_seconds':time.monotonic()-began,'limitations':['Multiset fingerprints verify reconstructed evidence with cryptographic collision resistance, not an independent source-by-source manual review.','Byline affiliation correctness means consistency with retained OpenAlex evidence, not verified current employment.','Count reconciliation is relative to the pinned harvest, not proof of the entire real-world bibliography.']}

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--as-of',default=date.today().isoformat());args=parser.parse_args()
    result=audit(ROOT/'data/raw/full-corpus/corpus.sqlite3',args.as_of)
    write_json(ROOT/'data/raw/full-corpus/integrity-audit.json',result)
    print(json.dumps({k:v for k,v in result.items() if k not in ['rejected','evidence_fingerprints','expected_fingerprints','state']},indent=2))
    raise SystemExit(0 if result['structurally_valid'] else 1)
