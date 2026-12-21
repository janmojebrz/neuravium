"""Explicit toy fixtures in temporary SQLite only; never published as research data."""
import sys
from pathlib import Path
from contextlib import closing
import sqlite3
import tempfile
import unittest
from test_pipeline import toy_work
from vandy_pipeline.corpus import SCHEMA,accept,save
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts/data/audit'))
from corpus_audit import audit, Fingerprint

class AuditTests(unittest.TestCase):
    def test_multiset_fingerprint_keeps_multiplicity_and_ignores_order(self):
        a,b,c=Fingerprint(),Fingerprint(),Fingerprint()
        for x in [('a',1),('b',2)]:a.add(x)
        for x in [('b',2),('a',1)]:b.add(x)
        c.add(('a',1));c.add(('a',1))
        self.assertEqual(a.result(),b.result());self.assertNotEqual(a.result(),c.result())
    def test_readonly_audit_detects_source_and_affiliation_corruption(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'toy.sqlite3'
            with closing(sqlite3.connect(p)) as db,db:
                db.executescript(SCHEMA);accept(db,toy_work())
                for key,value in [('expected',1),('latest_source_count',1),('cursor',None)]:save(db,key,value)
                db.execute('INSERT INTO pages VALUES(?,?,?,?)',('*',None,1,'TEST-ONLY'))
            self.assertTrue(audit(p,'2026-12-05')['structurally_valid'])
            with closing(sqlite3.connect(p)) as db,db:
                db.execute('UPDATE people SET vu=0');db.execute("UPDATE works SET hash='TEST-CORRUPTION'")
            result=audit(p,'2026-12-05')
            self.assertFalse(result['structurally_valid']);self.assertEqual(result['errors']['person_affiliation_union'],2);self.assertEqual(result['errors']['work_hash'],1)
