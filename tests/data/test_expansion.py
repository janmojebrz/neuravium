"""Offline, explicitly toy-only expansion and recovery tests."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from test_pipeline import FakeSource, toy_work
from vandy_pipeline.client import PipelineError, Client
from test_pipeline import FakeResponse
from vandy_pipeline.expansion import allocate, collect_expansion


class AnnualSource(FakeSource):
    estimated_cost_usd = 0
    def get(self, path, params=None):
        if path != "/works":
            return super().get(path, params)
        year = int(params["filter"].split("publication_year:")[1].split(",")[0])
        if year == 2025 and self.fail:
            raise PipelineError("TEST DOUBLE interrupted")
        work = toy_work(year, (year, year + 1))
        work["publication_date"], work["publication_year"] = f"{year}-04-12", year
        self.calls.append((path, params))
        return {"results": [deepcopy(work)]}


class ExpansionTests(unittest.TestCase):
    def test_even_allocation_and_sparse_years(self):
        self.assertEqual(allocate(10000, {y: 4000 for y in range(2010, 2026)}), {y: 625 for y in range(2010, 2026)})
        self.assertEqual(allocate(5, {2023: 1, 2024: 10, 2025: 10}), {2023: 1, 2024: 2, 2025: 2})
        with self.assertRaises(PipelineError):
            allocate(11, {2023: 10})

    def test_interruption_resumes_committed_year_without_refetching(self):
        source = AnnualSource({})
        source.fail = True
        survey = {"available_by_year": {2024: 10, 2025: 10}}
        with tempfile.TemporaryDirectory() as tmp, patch("vandy_pipeline.expansion.inventory", return_value=survey):
            with self.assertRaises(PipelineError):
                collect_expansion(source, checkpoint_root=tmp, limit=2, start="2024-01-01", end="2025-12-31")
            source.calls.clear(); source.fail = False
            data, manifest, _ = collect_expansion(source, checkpoint_root=tmp, limit=2, start="2024-01-01", end="2025-12-31")
            pages = [params for path, params in source.calls if path == "/works"]
            self.assertEqual(len(pages), 1)
            self.assertIn("publication_year:2025", pages[0]["filter"])
            self.assertIn("sample", pages[0]); self.assertNotIn("sort", pages[0])
            self.assertEqual(len(data["publications"]), 2)
            self.assertEqual(manifest["sampling"]["actual_by_year"], {2024: 1, 2025: 1})

    def test_partial_year_rejected_before_network(self):
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(PipelineError):
            collect_expansion(AnnualSource({}), checkpoint_root=tmp, limit=2, start="2024-02-01", end="2025-12-31")

    def test_free_allowance_cap_stops_before_an_extra_list_request(self):
        with tempfile.TemporaryDirectory() as tmp:
            client = Client(tmp, max_cost_usd=.0001, interval=0)
            with patch.object(client.opener, "open", return_value=FakeResponse({"results": []})) as request:
                client.get('/works', {'page':1})
                with self.assertRaises(PipelineError):
                    client.get('/works', {'page':2})
                self.assertEqual(request.call_count, 1)
