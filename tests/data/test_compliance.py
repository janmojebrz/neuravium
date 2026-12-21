"""Offline compliance guards; no real requests or research fixtures are created."""
import sys
from pathlib import Path
import unittest
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts/data'))
from vandy_pipeline.client import metadata_request_cost,Client,PipelineError

class ComplianceTests(unittest.TestCase):
    def test_filter_lists_and_singletons_have_verified_costs(self):
        self.assertEqual(metadata_request_cost('https://api.openalex.org/works'),.0001)
        self.assertEqual(metadata_request_cost('https://api.openalex.org/works?filter=type:article'),.0001)
        for path in ['/works/W1','/institutions/I200719446','/rate-limit']:
            self.assertEqual(metadata_request_cost('https://api.openalex.org'+path),0)
    def test_content_search_and_unreviewed_operations_stop_before_network(self):
        client=Client(ROOT/'data/raw/openalex',offline=False)
        for path,params in [('/text',None),('/content/W1',None),('/works',{'search':'TEST ONLY'}),('/works',{'filter':'title.search:TEST'}),('/works',{'rerank':'true'})]:
            with self.subTest(path=path,params=params),patch.object(client.opener,'open') as request:
                with self.assertRaises(PipelineError):client.get(path,params)
                request.assert_not_called()
        for key in ['API_KEY','api-key','Authorization','cookie','mailto']:
            with patch.object(client.opener,'open') as request:
                with self.assertRaises(PipelineError):client.get('/works',{key:'TEST_SECRET_ONLY'})
                request.assert_not_called()
        with self.assertRaises(PipelineError):metadata_request_cost('http://api.openalex.org/works')
        for key in ['API_KEY','api-key','Authorization','cookie','mailto']:
            with patch.object(client.opener,'open') as request:
                with self.assertRaises(PipelineError):client.get('/works',{key:'TEST_SECRET_ONLY'})
                request.assert_not_called()
        with self.assertRaises(PipelineError):metadata_request_cost('https://other.invalid/works')
