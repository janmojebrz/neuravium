"""Synthetic test doubles only; never write fabricated research into project datasets."""
from contextlib import closing
from copy import deepcopy
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from test_pipeline import FakeSource, toy_work
from vandy_pipeline.client import Client,PipelineError,metadata_request_cost,digest,encode,write_json
from vandy_pipeline.corpus import SCHEMA,accept
from vandy_pipeline.updates import configuration,collect_delta,materialize,verify_delta_provenance,check_missing_window

class RecentSource(FakeSource):
    key='TEST-ONLY';offline=True
    def get(self,path,params=None):
        if path!='/works':return super().get(path,params)
        self.calls.append((path,params))
        w=toy_work(1 if params['cursor']=='*' else 2)
        w['created_date']='2024-02-05T00:00:00'
        return {'meta':{'count':2,'next_cursor':'SECOND' if params['cursor']=='*' else None},'results':[w]}

class UpdateTests(unittest.TestCase):
    def test_missing_window_checks_preserve_parent_and_prepare_scope_exclusion_only_for_review(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);directory=root/'recent-test';parent=root/'parent.sqlite3';app=root/'app.sqlite3'
            with closing(sqlite3.connect(parent)) as db:
                db.executescript(SCHEMA)
                with db:
                    for i in range(1,5):accept(db,toy_work(i))
            with closing(sqlite3.connect(app)) as db,db:
                db.execute('CREATE TABLE publications(id TEXT,date TEXT,eligible INTEGER)')
                db.executemany('INSERT INTO publications VALUES(?,?,1)',[(f'W{i}','2025-01-02')for i in range(1,5)])
            collect_delta(RecentSource({}),directory,self.config())
            gone=toy_work(3,institution='https://openalex.org/I901861585')
            moved=toy_work(4);moved.update(publication_date='2024-09-01',publication_year=2024)
            checker=FakeSource({},singletons={'/works/W3':gone,'/works/W4':moved})
            review=check_missing_window(checker,directory,app,self.config())
            self.assertEqual(review['checked_missing_ids'],2);self.assertTrue(review['requires_exclusion_approval'])
            before=parent.read_bytes()
            with self.assertRaises(PipelineError):materialize(directory,parent,root/'cache')
            result=materialize(directory,parent,root/'cache',prepare_exclusions=True)
            self.assertEqual(parent.read_bytes(),before);self.assertEqual(result['works'],3)
            with closing(sqlite3.connect(directory/'source.sqlite3')) as db:
                self.assertEqual(db.execute('SELECT count(*) FROM rejected').fetchone()[0],1)
                self.assertEqual(db.execute("SELECT date FROM works WHERE id='https://openalex.org/W4'").fetchone()[0],'2024-09-01')

    def config(self):return configuration('2025-02-05',90,'corpus-TEST_ONLY')

    def test_paid_sync_filters_and_sorts_block_before_network_even_with_a_key(self):
        for params in [{'filter':'from_created_date:2024-01-01'},{'filter':'to_updated_date:2024-01-01'},{'sort':'updated_date:desc'},{'sort':'-created_date'},{'FROM_UPDATED_DATE':'2024-01-01'}]:
            with self.subTest(params=params),tempfile.TemporaryDirectory() as temp:
                client=Client(Path(temp),api_key='TEST_ONLY_SECRET')
                with patch.object(client.opener,'open') as network:
                    with self.assertRaisesRegex(PipelineError,'paid'):client.get('/works',params)
                    network.assert_not_called()
        self.assertEqual(metadata_request_cost('https://api.openalex.org/works?select=created_date,updated_date&filter=from_publication_date:2024-01-01'),.0001)

    def test_window_bound_and_missing_credentials_fail_closed(self):
        for days in [0,1,181,10000]:
            with self.assertRaises(PipelineError):configuration('2024-02-05',days,'TEST_ONLY')
        with tempfile.TemporaryDirectory() as temp:
            source=RecentSource({});source.offline=False;source.key=None
            with self.assertRaisesRegex(PipelineError,'free OPENALEX'):collect_delta(source,temp,self.config())
            self.assertFalse(source.calls)

    def test_keyless_basic_paging_is_bounded_by_the_official_depth_limit(self):
        class Basic(RecentSource):
            key=None;offline=False
            def get(self,path,params=None):
                self.calls.append((path,params))
                return {'meta':{'count':2},'results':[toy_work(1),toy_work(2)]}
        with tempfile.TemporaryDirectory() as temp:
            config=self.config();config['paging']='basic';client=Basic({})
            self.assertEqual(collect_delta(client,temp,config)['state'],'collected')
            self.assertEqual(client.calls[0][1]['page'],1)
            self.assertNotIn('cursor',client.calls[0][1])
        class TooLarge(Basic):
            def get(self,path,params=None):return {'meta':{'count':10001},'results':[]}
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaisesRegex(PipelineError,'basic paging limit'):collect_delta(TooLarge({}),temp,config)

    def test_generic_projection_and_latest_gate_use_actual_counts_not_fixed_corpus_totals(self):
        from vandy_pipeline.application import build
        from vandy_pipeline.latest_index import prepare_latest
        from vandy_pipeline.update_validation import validate_candidate
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            (root/'docs').mkdir();(root/'data/raw').mkdir(parents=True);(root/'data/processed').mkdir();(root/'data/reference').mkdir()
            (root/'docs/CORPUS_RECONCILIATION.json').write_text(json.dumps({'audit':{'structurally_valid':True},'source_accounting':{'errors':[]}}))
            (root/'data/reference/institution_locations.json').write_text(json.dumps({'locations':[],'verified_on':'2025-02-05'}))
            source=root/'data/raw/test-only.sqlite3'
            with closing(sqlite3.connect(source)) as db:
                db.executescript(SCHEMA)
                with db:
                    accept(db,toy_work(1));accept(db,toy_work(2))
                    db.execute("INSERT INTO pages VALUES('*',NULL,2,'2025-02-05T00:00:00Z')")
            target=build(root,'2025-02-05',source=source,freshness={'mode':'TEST_ONLY'})
            prepare_latest(root,target.name)
            result=validate_candidate(root,target.name)
            self.assertEqual(result['accepted'],2);self.assertEqual(result['researchers'],2)
            self.assertEqual(result['evidence_rows'],2)
            with closing(sqlite3.connect(root/'data/indexes'/target.name/'latest.sqlite3')) as db:
                self.assertEqual(db.execute('SELECT count(*) FROM papers_fts').fetchone()[0],2)
            # No fabricated index date or first-observed timestamp is inferred for the baseline.
                self.assertEqual(db.execute('SELECT count(*) FROM papers WHERE source_created IS NOT NULL OR observed IS NOT NULL').fetchone()[0],0)

    def test_cached_intelligence_evidence_keeps_sql_order_and_observed_exclusion(self):
        from vandy_pipeline.application import build
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);(root/'docs').mkdir();(root/'data/raw').mkdir(parents=True);(root/'data/processed').mkdir();(root/'data/reference').mkdir()
            (root/'docs/CORPUS_RECONCILIATION.json').write_text(json.dumps({'audit':{'structurally_valid':True},'source_accounting':{'errors':[]}}))
            (root/'data/reference/institution_locations.json').write_text(json.dumps({'locations':[],'verified_on':'2025-02-05'}))
            source=root/'data/raw/test-only.sqlite3'
            with closing(sqlite3.connect(source)) as db:
                db.executescript(SCHEMA)
                with db:
                    for i in range(1,5):
                        raw=toy_work(i,author_numbers=(1 if i<3 else 2,))
                        raw['topics']=[{'id':f'https://openalex.org/T{t}','display_name':f'TEST ONLY topic {t}','field':{'id':f'https://openalex.org/fields/{t}','display_name':f'TEST ONLY field {t}'}} for t in [1,2]]
                        raw['primary_topic']=raw['topics'][0 if i<3 else 1]
                        accept(db,raw)
                    db.execute("INSERT INTO pages VALUES('*',NULL,4,'2025-02-05T00:00:00Z')")
            target=build(root,'2025-02-05',source=source)
            with closing(sqlite3.connect(target/'app.sqlite3')) as db:
                engine=json.loads(db.execute("SELECT body FROM metadata WHERE key='intelligence'").fetchone()[0])
                pair=engine['connections'][0]
                self.assertEqual(pair['score'],1)
                for person,evidence in [(pair['a'],pair['evidenceA']),(pair['b'],pair['evidenceB'])]:
                    expected=[r[0] for r in db.execute('SELECT DISTINCT t.work FROM topic_work t JOIN bylines b ON b.work=t.work JOIN publications p ON p.id=t.work WHERE b.person=? AND p.eligible=1 AND t.topic IN (?,?) ORDER BY p.date DESC,t.work',(person['id'],'T1','T2'))]
                    self.assertEqual(evidence,expected)

    def test_each_delta_record_requires_an_exact_retained_source_hash_match(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);collect_delta(RecentSource({}),root,self.config())
            response={'results':[]}
            with closing(sqlite3.connect(root/'delta.sqlite3')) as db:
                response['results']=[json.loads(r[0]) for r in db.execute('SELECT body FROM records')]
                hashed=digest(encode(response));reference={'cache_file':'versions/TEST_ONLY.json','response_sha256':hashed,'retrieved_at':'2025-02-05T00:00:00Z','url':'https://api.openalex.org/works?TEST_ONLY'}
                body=json.dumps(reference)
                with db:db.execute('INSERT INTO sources VALUES(?,?)',(digest(body.encode()),body))
            file=root/'openalex/versions/TEST_ONLY.json';write_json(file,{'response':response,'response_sha256':hashed})
            self.assertEqual(verify_delta_provenance(root)['verified_records'],2)
            response['results'][0]['display_name']='TEST_ONLY_CORRUPTION'
            write_json(file,{'response':response,'response_sha256':hashed})
            with self.assertRaisesRegex(PipelineError,'source hash mismatch'):verify_delta_provenance(root)

    def test_cursor_resume_never_reissues_committed_page_and_counts_reconcile(self):
        with tempfile.TemporaryDirectory() as temp:
            def interrupted(report):raise KeyboardInterrupt
            with self.assertRaises(KeyboardInterrupt):collect_delta(RecentSource({}),temp,self.config(),progress=interrupted)
            source=RecentSource({});result=collect_delta(source,temp,self.config())
            self.assertEqual(result['state'],'collected');self.assertEqual(result['records'],2)
            self.assertEqual([p['cursor'] for _,p in source.calls],['SECOND'])
            self.assertTrue(all('from_created_date' not in p['filter'] and p['sort']=='publication_date:desc' for _,p in source.calls))

    def test_drift_and_pulled_records_block_preparation(self):
        class Drift(RecentSource):
            def get(self,path,params=None):
                r=super().get(path,params)
                if path=='/works' and params['cursor']!='*':r['meta']['count']=3
                return r
        class Pulled(RecentSource):
            def get(self,path,params=None):
                r=super().get(path,params)
                if path=='/works':r['results'][0]['is_pulled']=True
                return r
        for client in [Drift({}),Pulled({})]:
            with tempfile.TemporaryDirectory() as temp:
                r=collect_delta(client,temp,self.config());self.assertEqual(r['state'],'needs_review')
                with self.assertRaisesRegex(PipelineError,'Partial'):materialize(temp,Path(temp)/'missing.sqlite3',temp)

    def test_fork_replaces_edges_and_affiliation_evidence_without_touching_parent(self):
        class Changed(RecentSource):
            def get(self,path,params=None):
                r=super().get(path,params)
                if path=='/works':
                    r['results'][0]['authorships'][1]['institutions']=[{'id':'https://openalex.org/I901861585','display_name':'TEST ONLY VUMC','country_code':'US'}]
                    if params['cursor']=='SECOND':r['results'][0]['authorships'][1]['author']['id']='https://openalex.org/A3'
                return r
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);parent=root/'parent.sqlite3'
            with closing(sqlite3.connect(parent)) as db:
                db.executescript(SCHEMA)
                with db:accept(db,toy_work(1))
            before=parent.read_bytes();directory=root/'recent-test';collect_delta(Changed({}),directory,self.config())
            result=materialize(directory,parent,root/'cache')
            self.assertEqual(parent.read_bytes(),before);self.assertEqual(result['new_work_records'],1)
            with closing(sqlite3.connect(directory/'source.sqlite3')) as db:
                self.assertEqual(db.execute("SELECT vu,vumc FROM people WHERE id='https://openalex.org/A2'").fetchone(),(0,1))
                self.assertEqual(db.execute('SELECT count(*) FROM edges').fetchone()[0],2)
                self.assertEqual(db.execute("SELECT count(*) FROM edges WHERE work='https://openalex.org/W2' AND target='https://openalex.org/A2'").fetchone()[0],0)
                self.assertEqual(db.execute('SELECT count(*) FROM update_audit').fetchone()[0],2)
                # Existing records must not acquire an invented first-observed timestamp.
                self.assertIsNone(db.execute("SELECT observed FROM work_freshness WHERE id='https://openalex.org/W1'").fetchone()[0])
            second=materialize(directory,parent,root/'cache');self.assertEqual(second['works'],2)

    def test_changed_configuration_and_corrupted_delta_preserve_checkpoint(self):
        with tempfile.TemporaryDirectory() as temp:
            collect_delta(RecentSource({}),temp,self.config())
            other=deepcopy(self.config());other['through']='2025-02-06'
            with self.assertRaisesRegex(PipelineError,'configuration'):collect_delta(RecentSource({}),temp,other)
            with closing(sqlite3.connect(Path(temp)/'delta.sqlite3')) as db,db:
                db.execute("UPDATE records SET hash='TEST_CORRUPTION'")
            parent=Path(temp)/'parent.sqlite3'
            with closing(sqlite3.connect(parent)) as db:db.executescript(SCHEMA)
            with self.assertRaisesRegex(PipelineError,'checksum'):materialize(temp,parent,temp)
