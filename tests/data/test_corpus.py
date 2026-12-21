"""Offline corpus tests: clearly marked toy doubles, never research outputs."""
from contextlib import closing
import sqlite3
import tempfile
import unittest
from pathlib import Path
from test_pipeline import FakeSource, toy_work
from vandy_pipeline.client import PipelineError
from vandy_pipeline.corpus import SCHEMA, accept, collect_corpus, reserve_daily, search, status

class CursorSource(FakeSource):
    key = 'TEST-ONLY'
    offline = True
    def get(self, path, params=None):
        if path != '/works': return super().get(path, params)
        self.calls.append((path, params))
        return {'meta': {'count': 2, 'next_cursor': 'NEXT' if params['cursor']=='*' else None},
                'results':[toy_work(1 if params['cursor']=='*' else 2)]}

class CorpusTests(unittest.TestCase):
    def test_cursor_resume_atomic_pages_and_offline_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            first=CursorSource({})
            def interrupt(report): raise KeyboardInterrupt
            with self.assertRaises(KeyboardInterrupt):collect_corpus(first,tmp,progress=interrupt)
            second=CursorSource({})
            result=collect_corpus(second,tmp)
            self.assertTrue(result['complete']);self.assertEqual(result['counts']['works'],2)
            self.assertEqual([q['cursor'] for p,q in second.calls if p=='/works'],['NEXT'])
            with closing(sqlite3.connect(Path(tmp)/'corpus.sqlite3')) as db:
                self.assertEqual(len(search(db,'TEST')),2)
                self.assertEqual(search(db,'A1')[0]['id'],'https://openalex.org/A1')
                self.assertFalse(search(db,'" OR missing'))
                self.assertEqual(db.execute('PRAGMA quick_check').fetchone()[0],'ok')

    def test_no_key_cannot_continue_cursor(self):
        with tempfile.TemporaryDirectory() as tmp:
            source=CursorSource({});source.key=None;source.offline=False
            with self.assertRaisesRegex(PipelineError,'activated free'):collect_corpus(source,tmp)
            self.assertEqual(len([q for p,q in source.calls if p=='/works']),1)
            with closing(sqlite3.connect(Path(tmp)/'corpus.sqlite3')) as db:self.assertEqual(status(db)['counts']['works'],1)

    def test_dedup_and_publication_time_affiliation(self):
        with closing(sqlite3.connect(':memory:')) as db:
            db.executescript(SCHEMA)
            work=toy_work();accept(db,work);accept(db,work)
            self.assertEqual(status(db)['counts']['works'],1)
            self.assertEqual(status(db)['counts']['people'],2)
            work=toy_work(2);work['authorships'][1]['institutions']=[{'id':'https://openalex.org/I901861585'}]
            accept(db,work)
            self.assertEqual(db.execute("SELECT vu,vumc FROM bylines WHERE work=? AND person=?",('https://openalex.org/W2','https://openalex.org/A2')).fetchone(),(0,1))
            self.assertEqual(db.execute("SELECT vu,vumc FROM people WHERE id='https://openalex.org/A2'").fetchone(),(1,1))

    def test_rejected_record_cannot_be_called_complete(self):
        with tempfile.TemporaryDirectory() as tmp:
            class Bad(CursorSource):
                def get(self,path,params=None):
                    value=super().get(path,params)
                    if path=='/works':value['results'][0]['cited_by_count']=-1
                    return value
            result=collect_corpus(Bad({}),tmp)
            self.assertFalse(result['complete']);self.assertEqual(result['state'],'needs_reconciliation')

    def test_daily_allowance_survives_new_connection(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'budget.sqlite3'
            reserve_daily(path,.4999);reserve_daily(path,.0001)
            with self.assertRaises(PipelineError):reserve_daily(path,.0001)
