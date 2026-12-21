"""Offline tests. Toy records here are test doubles, never research datasets."""

from copy import deepcopy
from io import BytesIO
import json
import gzip
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit, quote

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/data"))
from vandy_pipeline import INSTITUTIONS, VU, VUMC  # noqa: E402
from vandy_pipeline.client import Client, PipelineError, digest  # noqa: E402
from vandy_pipeline.model import normalize, validate  # noqa: E402
from vandy_pipeline.pipeline import SELECT, collect, publish, validate_snapshot  # noqa: E402


def toy_work(number=1, author_numbers=(1, 2), institution=VU):
    """Deliberately minimal mock objects; not real OpenAlex records."""
    return {"id": f"https://openalex.org/W{number}", "display_name": None,
            "publication_date": "2025-01-02", "publication_year": 2025,
            "type": "article", "cited_by_count": None, "doi": None,
            "authors_count": len(author_numbers), "is_authors_truncated": False,
            "authorships": [{"author": {"id": f"https://openalex.org/A{n}", "display_name": "TEST DOUBLE"},
                             "institutions": [{"id": institution, "display_name": INSTITUTIONS[institution][0]}]}
                            for n in author_numbers], "topics": [], "referenced_works": []}


class FakeResponse(BytesIO):
    headers = {"X-RateLimit-Remaining": "999"}

    def __init__(self, data):
        super().__init__(json.dumps(data).encode())


class FakeSource:
    def __init__(self, pages, singletons=None):
        self.pages, self.singletons = pages, singletons or {}
        self.requests = self.hits = 0
        self.sources = []
        self.calls = []

    def get(self, path, params=None):
        self.calls.append((path, params))
        if path.startswith("/institutions/"):
            iid = "https://openalex.org/" + path.rsplit("/", 1)[1]
            name, ror = INSTITUTIONS[iid]
            return {"id": iid, "display_name": name, "ror": ror}
        if path == "/works":
            return {"results": deepcopy(self.pages.get(params["page"], []))}
        return deepcopy(self.singletons[path])


class ModelTests(unittest.TestCase):
    def test_stable_ids_dedup_same_name_does_not_merge(self):
        data = normalize([toy_work(1), toy_work(2, (2, 3))])
        self.assertEqual(len(data["researchers"]), 3)
        self.assertEqual(data["researchers"][1]["publication_ids"], ["https://openalex.org/W1", "https://openalex.org/W2"])
        self.assertTrue(validate(data, 2)["valid"])

    def test_edges_are_undirected_and_have_unique_publication_evidence(self):
        data = normalize([toy_work(1, (2, 1, 1)), toy_work(2, (1, 2))])
        self.assertEqual(data["coauthorships"], [{"source": "https://openalex.org/A1", "target": "https://openalex.org/A2",
                                              "weight": 2, "publication_ids": ["https://openalex.org/W1", "https://openalex.org/W2"]}])
        validate(data, 2)

    def test_missing_values_and_unresolved_author_stay_unresolved(self):
        work = toy_work()
        work["authorships"][0]["author"]["id"] = None
        data = normalize([work])
        self.assertIsNone(data["publications"][0]["title"])
        self.assertIsNone(data["publications"][0]["cited_by_count"])
        self.assertIsNone(data["publications"][0]["authorships"][0]["researcher_id"])
        self.assertEqual(data["quality"]["counts"]["unresolved_authorships"], 1)
        validate(data)

    def test_vumc_only_is_not_university(self):
        with self.assertRaises(PipelineError):
            normalize([toy_work(institution=VUMC)])

    def test_shared_vu_vumc_retained_and_labelled(self):
        work = toy_work()
        work["authorships"][0]["institutions"].append({"id": VUMC})
        data = normalize([work])
        self.assertTrue(data["publications"][0]["has_vumc_affiliation"])
        self.assertEqual(len(data["institutions"]), 2)
        validate(data)

    def test_orcid_conflicts_reported_not_merged(self):
        work = toy_work()
        for a in work["authorships"]:
            a["author"]["orcid"] = "https://orcid.org/TEST-ONLY"
        data = normalize([work])
        self.assertEqual(len(data["researchers"]), 2)
        self.assertEqual(len(data["quality"]["orcid_conflicts"]), 1)

    def test_consortium_retains_authorships_without_quadratic_edges(self):
        data = normalize([toy_work(author_numbers=tuple(range(1, 102)))])
        self.assertEqual(len(data["researchers"]), 101)
        self.assertEqual(data["coauthorships"], [])
        self.assertEqual(data["quality"]["pairwise_omitted_publication_ids"], ["https://openalex.org/W1"])
        validate(data)

    def test_validation_rejects_corruption(self):
        mutations = [lambda d: d["researchers"].clear(),
                     lambda d: d["publications"][0].update(publication_date="bad"),
                     lambda d: d["publications"][0].update(cited_by_count=-1),
                     lambda d: d["publications"][0].update(authors_count=100),
                     lambda d: d["coauthorships"][0].update(weight=9),
                     lambda d: d["publications"].append(deepcopy(d["publications"][0])),
                     lambda d: d["researchers"][0].update(institution_ids=[])]
        for mutate in mutations:
            with self.subTest(mutation=mutate):
                data = normalize([toy_work()])
                mutate(data)
                with self.assertRaises(PipelineError):
                    validate(data)

    def test_topic_hierarchy_and_external_citation_preserved(self):
        work = toy_work()
        topic = {"id": "https://openalex.org/T1", "display_name": "TEST ONLY", "score": 0.8,
                 "field": {"id": "https://openalex.org/fields/1", "display_name": "TEST ONLY"}}
        work.update(topics=[topic], primary_topic=topic, referenced_works=["https://openalex.org/W99"])
        data = normalize([work])
        self.assertEqual(data["topics"][0]["field"], topic["field"])
        self.assertEqual(data["publications"][0]["referenced_work_ids"], ["https://openalex.org/W99"])
        validate(data)


class CollectionTests(unittest.TestCase):
    def test_select_uses_api_fields_not_snapshot_only_authors_count(self):
        self.assertNotIn("authors_count", SELECT.split(","))
        self.assertIn("authorships", SELECT.split(","))

    def test_real_request_shape_and_api_payload_without_authors_count(self):
        work = toy_work()
        del work["authors_count"]
        with tempfile.TemporaryDirectory(dir=ROOT / "tests/data") as tmp:
            client = Client(tmp, interval=0, retries=0)
            def respond(request, **kwargs):
                path = urlsplit(request.full_url).path
                if path.startswith("/institutions/"):
                    iid = "https://openalex.org/" + path.rsplit("/", 1)[1]
                    name, ror = INSTITUTIONS[iid]
                    return FakeResponse({"id": iid, "display_name": name, "ror": ror})
                query = parse_qs(urlsplit(request.full_url).query)
                self.assertEqual(query["page"], ["1"])
                self.assertEqual(query["per_page"], ["100"])
                self.assertEqual(query["sort"], ["publication_date:desc"])
                self.assertEqual(query["filter"], [f"authorships.institutions.id:{VU},from_publication_date:2024-01-01,to_publication_date:2026-12-04,type:article|review|preprint"])
                return FakeResponse({"results": [work]})
            with patch.object(client.opener, "open", side_effect=respond):
                data, _, _ = collect(client, limit=1, start="2024-01-01", end="2026-12-04")
            self.assertEqual(data["publications"][0]["authors_count"], 2)
            self.assertTrue(validate(data)["valid"])

    def test_missing_truncation_metadata_at_list_boundary_fetches_singleton(self):
        partial = toy_work(author_numbers=tuple(range(1, 101)))
        del partial["authors_count"]
        del partial["is_authors_truncated"]
        complete = toy_work(author_numbers=tuple(range(1, 102)))
        del complete["authors_count"]
        del complete["is_authors_truncated"]
        source = FakeSource({1: [partial]}, {"/works/W1": complete})
        data, _, _ = collect(source, limit=1, start="2024-01-01", end="2026-12-04")
        self.assertIn(("/works/W1", None), source.calls)
        self.assertEqual(data["publications"][0]["authors_count"], 101)

    def test_500_bound_dedup_pagination_and_source_scope(self):
        pages = {i: [toy_work(n) for n in range((i-1)*100+1, i*100+1)] for i in range(1, 6)}
        pages[2][0] = toy_work(1)  # repeated ID must not count toward 500
        pages[6] = [toy_work(501), toy_work(502)]
        source = FakeSource(pages)
        data, manifest, _ = collect(source, limit=500, start="2024-01-01", end="2026-12-04")
        self.assertEqual(len(data["publications"]), 500)
        self.assertEqual(manifest["exclusions"], {"duplicate_work_id": 1})
        self.assertEqual(manifest["requested_publications"], 500)
        self.assertEqual(source.calls[-1][1]["page"], 6)
        self.assertIn("authorships.institutions.id:" + VU, manifest["query"]["filter"])
        self.assertNotIn("cursor", manifest["query"])

    def test_truncated_authors_refetched_before_scope_decision(self):
        partial = toy_work(institution=VUMC)
        partial.update(authors_count=3, is_authors_truncated=True)
        complete = toy_work(author_numbers=(1, 2, 3))
        source = FakeSource({1: [partial]}, {"/works/W1": complete})
        data, _, _ = collect(source, limit=1, start="2024-01-01", end="2026-12-04")
        self.assertEqual(len(data["researchers"]), 3)
        self.assertIn(("/works/W1", None), source.calls)

    def test_incomplete_sample_and_invalid_options_fail(self):
        for limit, start, end in ((2, "2024-01-01", "2026-01-01"),
                                   (501, "2024-01-01", "2026-01-01"),
                                   (1, "2026-01-01", "2024-01-01")):
            with self.subTest(limit=limit, start=start), self.assertRaises(PipelineError):
                collect(FakeSource({1: [toy_work()]}), limit=limit, start=start, end=end)

    def test_vumc_only_and_bad_records_are_reported(self):
        bad = toy_work(2)
        bad["cited_by_count"] = -1
        data, provenance, _ = collect(FakeSource({1: [toy_work(1, institution=VUMC), bad, toy_work(3)]}),
                                       limit=1, start="2024-01-01", end="2026-01-01")
        self.assertEqual(provenance["exclusions"], {"no_explicit_vu_affiliation": 1, "invalid_record": 1})
        self.assertEqual(data["publications"][0]["id"], "https://openalex.org/W3")

    def test_publish_and_checksum_validation(self):
        data, provenance, institutions = collect(FakeSource({1: [toy_work()]}), limit=1,
                                                  start="2024-01-01", end="2026-01-01")
        with tempfile.TemporaryDirectory(dir=ROOT / "tests/data") as tmp:
            snapshot = publish(tmp, data, provenance, institutions)
            self.assertTrue(validate_snapshot(snapshot)["valid"])
            (snapshot / "publications.json").write_text("[]")
            with self.assertRaises(PipelineError):
                validate_snapshot(snapshot)

    def test_compressed_json_preserves_semantics_and_detects_corruption(self):
        data, provenance, institutions = collect(FakeSource({1: [toy_work()]}), limit=1,
                                                  start="2024-01-01", end="2026-01-01")
        with tempfile.TemporaryDirectory(dir=ROOT / "tests/data") as tmp:
            snapshot = publish(tmp, data, provenance, institutions)
            plain = snapshot / "publications.json"
            compressed = snapshot / "publications.json.gz"
            compressed.write_bytes(gzip.compress(plain.read_bytes(), mtime=0))
            plain.unlink()  # temporary toy fixture, never a real snapshot
            manifest_path = snapshot / "manifest.json"
            manifest = json.loads(manifest_path.read_text())
            del manifest["file_sha256"][plain.name]
            manifest["file_sha256"][compressed.name] = digest(compressed.read_bytes())
            manifest_path.write_text(json.dumps(manifest))
            self.assertEqual(validate_snapshot(snapshot), provenance["validation"])
            compressed.write_bytes(compressed.read_bytes()[:-4])
            with self.assertRaisesRegex(PipelineError, "checksum mismatch"):
                validate_snapshot(snapshot)


class ClientTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=ROOT / "tests/data")
        self.addCleanup(self.tmp.cleanup)

    def client(self, **kw):
        return Client(self.tmp.name, interval=0, retries=0, **kw)

    def test_cache_replay_is_offline_and_credentials_never_written(self):
        client = self.client(api_key="SECRET-TEST-ONLY")
        client.key_checked = True
        with patch.object(client.opener, "open", return_value=FakeResponse({"results": []})) as request:
            client.get("/works", {"page": 1})
            self.assertEqual(request.call_args.args[0].get_header("Authorization"), "Bearer SECRET-TEST-ONLY")
        for p in Path(self.tmp.name).glob("*.json"):
            self.assertNotIn("SECRET-TEST-ONLY", p.read_text())
        offline = self.client(offline=True)
        with patch.object(offline.opener, "open", side_effect=AssertionError("No network permitted")):
            self.assertEqual(offline.get("/works", {"page": 1}), {"results": []})
            self.assertEqual(offline.hits, 1)

    def test_corrupt_cache_fails_and_refresh_replaces_it(self):
        client = self.client()
        with patch.object(client.opener, "open", return_value=FakeResponse({"results": []})):
            client.get("/works")
        p = next(Path(self.tmp.name).glob("*.json"))
        envelope = json.loads(p.read_text())
        envelope["response"] = {"tampered": True}
        p.write_text(json.dumps(envelope))
        with self.assertRaises(PipelineError):
            self.client(offline=True).get("/works")
        fresh = self.client(refresh=True)
        with patch.object(fresh.opener, "open", return_value=FakeResponse({"results": []})):
            self.assertEqual(fresh.get("/works"), {"results": []})

    def test_refresh_preserves_original_source_envelope(self):
        client = self.client()
        with patch.object(client.opener, "open", return_value=FakeResponse({"results": []})):
            client.get("/works")
        original = Path(self.tmp.name) / client.sources[0]["cache_file"]
        original_bytes = original.read_bytes()
        refreshed = self.client(refresh=True)
        with patch.object(refreshed.opener, "open", return_value=FakeResponse({"results": [], "meta": {"count": 0}})):
            refreshed.get("/works")
        self.assertEqual(original.read_bytes(), original_bytes)
        self.assertEqual(len(list((Path(self.tmp.name) / "versions").glob("*.json"))), 2)

    def test_network_failure_is_safe_and_does_not_cache(self):
        client = self.client()
        with patch.object(client.opener, "open", side_effect=URLError("SECRET-TEST-ONLY")):
            with self.assertRaises(PipelineError) as caught:
                client.get("/works")
        self.assertNotIn("SECRET-TEST-ONLY", str(caught.exception))
        self.assertFalse(list(Path(self.tmp.name).glob("*.json")))

    def test_request_cap_offline_miss_and_secret_query_rejection(self):
        for client, params in ((self.client(max_requests=0), {}),
                               (self.client(offline=True), {}),
                               (self.client(), {"api_key": "SECRET-TEST-ONLY"})):
            with self.subTest(params=bool(params)), self.assertRaises(PipelineError):
                client.get("/works", params)

    def test_paid_or_unverifiable_keys_rejected_before_collection(self):
        for rate in ({}, {"daily_budget_usd": 20, "daily_remaining_usd": 20, "prepaid_balance_usd": 0},
                     {"daily_budget_usd": 1, "daily_remaining_usd": 1, "prepaid_balance_usd": 1}):
            client = self.client(api_key="SECRET-TEST-ONLY")
            with patch.object(client.opener, "open", return_value=FakeResponse({"rate_limit": rate})) as request:
                with self.assertRaises(PipelineError):
                    client.get("/works")
                self.assertEqual(request.call_count, 1)
                self.assertFalse(list(Path(self.tmp.name).glob("*.json")))

    def test_free_key_check_is_not_cached(self):
        client = self.client(api_key="SECRET-TEST-ONLY")
        responses = [FakeResponse({"rate_limit": {"daily_budget_usd": 1, "daily_remaining_usd": 1, "prepaid_balance_usd": 0}}),
                     FakeResponse({"results": []})]
        with patch.object(client.opener, "open", side_effect=responses):
            client.get("/works")
        self.assertEqual(client.requests, 2)
        self.assertEqual(len(list(Path(self.tmp.name).glob("*.json"))), 1)

    def test_http_400_displays_response_and_url_without_retry_or_cache(self):
        client = self.client()
        client.retries = 3
        payload = {"error": "Invalid query parameters error", "message": "authors_count is not a valid select field"}
        error = HTTPError("https://api.openalex.org/works", 400, "bad request", {}, BytesIO(json.dumps(payload).encode()))
        with patch.object(client.opener, "open", side_effect=error) as request:
            with self.assertRaises(PipelineError) as caught:
                client.get("/works", {"select": "authors_count"})
        message = str(caught.exception)
        self.assertIn("HTTP 400", message)
        self.assertIn("https://api.openalex.org/works?select=authors_count", message)
        self.assertIn(payload["message"], message)
        self.assertEqual(request.call_count, 1)
        self.assertFalse(list(Path(self.tmp.name).rglob("*.json")))

    def test_http_errors_redact_nested_fields_bearer_and_encoded_configured_key(self):
        secret = "test+secret/with?symbols"
        payload = {"error": "bad query", "message": "See https://api.openalex.org/works?api_key=other-secret&select=bad " + quote(secret, safe=""),
                   "nested": {"api_key": "other-secret", "Authorization": "Bearer hidden-token", "access_token": "another-token"},
                   "echo": secret, "header": "Authorization: Bearer unknown-token"}
        client = self.client(api_key=secret)
        client.key_checked = True
        error = HTTPError("https://api.openalex.org/works", 400, "bad", {}, BytesIO(json.dumps(payload).encode()))
        with patch.object(client.opener, "open", side_effect=error):
            with self.assertRaises(PipelineError) as caught:
                client.get("/works")
        message = str(caught.exception)
        self.assertIn("bad query", message)
        self.assertIn("[REDACTED]", message)
        for value in (secret, quote(secret, safe=""), "other-secret", "hidden-token", "another-token", "unknown-token"):
            self.assertNotIn(value, message)

    def test_configured_key_is_redacted_before_decoding_percent_sequences(self):
        secret = "test%41+key/with-symbols"
        for echoed in (secret, quote(secret, safe=""), quote(quote(secret, safe=""), safe="")):
            with self.subTest(echoed=echoed):
                client = self.client(api_key=secret)
                client.key_checked = True
                body = json.dumps({"message": "echo " + echoed}).encode()
                error = HTTPError("https://api.openalex.org/works", 400, "bad", {}, BytesIO(body))
                with patch.object(client.opener, "open", side_effect=error):
                    with self.assertRaises(PipelineError) as caught:
                        client.get("/works")
                message = str(caught.exception)
                self.assertIn("[REDACTED]", message)
                self.assertNotIn("testA+key", message)
                self.assertNotIn(secret, message)

    def test_http_error_plaintext_empty_and_oversize_bodies_are_safe(self):
        for body, expected in ((b"Bad request: invalid select parameter", "invalid select parameter"),
                               (b"", "empty response"), (b"x" * 70000, "body omitted"),
                               (b"api_key=private-secret&select=bad\x1b[31m", "[REDACTED]")):
            with self.subTest(size=len(body)):
                client = self.client()
                error = HTTPError("https://api.openalex.org/works", 400, "bad", {}, BytesIO(body))
                with patch.object(client.opener, "open", side_effect=error):
                    with self.assertRaises(PipelineError) as caught:
                        client.get("/works")
                message = str(caught.exception)
                self.assertIn(expected, message)
                self.assertNotIn("private-secret", message)
                self.assertNotIn("\x1b", message)
                self.assertLess(len(message), 6000)

    def test_budget_limit_stops_without_retry(self):
        client = self.client()
        client.retries = 3
        error = HTTPError("https://api.openalex.org/works", 429, "limit", {}, BytesIO(b'{"reason":"daily_budget"}'))
        with patch.object(client.opener, "open", side_effect=error) as request:
            with self.assertRaises(PipelineError):
                client.get("/works")
            self.assertEqual(request.call_count, 1)

    def test_transient_failure_retries(self):
        client = self.client()
        client.retries = 1
        error = HTTPError("https://api.openalex.org/works", 503, "unavailable", {}, BytesIO())
        with patch.object(client.opener, "open", side_effect=[error, FakeResponse({"results": []})]), patch("vandy_pipeline.client.time.sleep"):
            self.assertEqual(client.get("/works"), {"results": []})
            self.assertEqual(client.requests, 2)


if __name__ == "__main__":
    unittest.main()
