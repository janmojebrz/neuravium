"""Collect an explicit 500-publication pilot, validate, then publish atomically."""

from collections import Counter
from datetime import date, datetime, timezone
import json
import gzip
from pathlib import Path
import shutil
import tempfile

from . import INSTITUTIONS, PIPELINE_VERSION, SCHEMA_VERSION, VU, VUMC
from .client import PipelineError, digest, now, write_json
from .model import affiliation_ids, entity_id, normalize, require, validate

# authors_count is a filter/snapshot field, not a selectable API attribute.
SELECT = "id,doi,display_name,publication_date,publication_year,type,cited_by_count,referenced_works,authorships,is_authors_truncated,topics,primary_topic,updated_date"
LIMITATIONS = [
    "Bounded recent article/review/preprint pilot, not all Vanderbilt research or a representative disciplinary sample.",
    "Direct VU ID matching excludes VUMC-only and child-institution-only records; shared VU/VUMC records remain labeled.",
    "Affiliations are publication-time evidence, not current employment. External coauthors remain separate from VU researchers.",
    "OpenAlex author IDs can split/merge people; names are never used to merge. ORCID collisions are reported, not silently merged.",
    "Missing titles/topics/citations remain null or empty; topics are OpenAlex classifications, not collaboration recommendations.",
    "Coauthorship means a shared byline, not personal interaction. Pairwise edges are omitted above 100 resolved authors; full authorships remain.",
    "OpenAlex singletons retain at most 5000 authors. Beyond that even authors_count can be capped; completeness cannot be guaranteed.",
    "Citations are counts at retrieval and outgoing reference IDs, not a complete citation graph. Reference targets can be outside the pilot.",
    "Basic paging operates on changing source data; duplicate IDs are removed, but late updates can shift page boundaries.",
    "No manual source review completed automatically. Review at least 5 publication records and affiliations before UI publication.",
]


def verify_institutions(client):
    results = []
    for iid, (name, ror) in INSTITUTIONS.items():
        record = client.get("/institutions/" + iid.rsplit("/", 1)[1])
        require(entity_id(record.get("id"), "I") == iid, "institution ID changed")
        require(record.get("display_name") == name, "institution name changed; review source identity")
        require(record.get("ror") == ror, "institution ROR changed; review source identity")
        results.append(record)
    return results


def collect(client, *, limit, start, end, max_pages=10):
    if not 1 <= limit <= 500 or not 1 <= max_pages <= 100:
        raise PipelineError("Pilot limit must be 1–500; max pages must be 1–100.")
    try:
        if date.fromisoformat(start) > date.fromisoformat(end):
            raise ValueError
    except ValueError:
        raise PipelineError("Use an ordered YYYY-MM-DD publication date range.") from None
    filters = f"authorships.institutions.id:{VU},from_publication_date:{start},to_publication_date:{end},type:article|review|preprint"
    base = {"filter": filters, "sort": "publication_date:desc", "per_page": 100, "select": SELECT}
    institutions = verify_institutions(client)
    selected, seen = {}, set()
    exclusions = Counter()
    for page in range(1, max_pages + 1):
        response = client.get("/works", {**base, "page": page})
        rows = response.get("results")
        if not isinstance(rows, list):
            raise PipelineError("OpenAlex response is missing results; no snapshot published.")
        for work in rows:
            wid = entity_id(work.get("id"), "W")
            if wid is None:
                exclusions["invalid_work_id"] += 1
                continue
            if wid in seen:
                exclusions["duplicate_work_id"] += 1
                continue
            seen.add(wid)
            authorships = work.get("authorships") or []
            count = work.get("authors_count")
            if (work.get("is_authors_truncated") or len(authorships) >= 100
                    or isinstance(count, int) and count > len(authorships)):
                work = client.get("/works/" + wid.rsplit("/", 1)[1])
                require(entity_id(work.get("id"), "W") == wid, "singleton work ID mismatch")
            if VU not in affiliation_ids(work):
                exclusions["no_explicit_vu_affiliation"] += 1
                continue
            try:
                publication_date = date.fromisoformat(work.get("publication_date"))
                if not date.fromisoformat(start) <= publication_date <= date.fromisoformat(end):
                    raise ValueError
            except (TypeError, ValueError):
                exclusions["invalid_or_out_of_range_date"] += 1
                continue
            if work.get("type") not in {"article", "review", "preprint"}:
                exclusions["out_of_scope_work_type"] += 1
                continue
            # Validate each candidate before accepting it toward the exact bound.
            try:
                validate(normalize([work]), expected_count=1, start=start, end=end)
            except PipelineError:
                exclusions["invalid_record"] += 1
                continue
            selected[wid] = work
            if len(selected) == limit:
                break
        if len(selected) == limit or not rows:
            break
    if len(selected) != limit:
        raise PipelineError(f"Collected {len(selected)} valid unique works, expected {limit}; no snapshot published. Cache retained; review date range/max pages.")
    dataset = normalize(list(selected.values()))
    duplicates = Counter(w.get("doi", "").lower() for w in selected.values() if w.get("doi"))
    dataset["quality"]["duplicate_dois"] = {doi: n for doi, n in sorted(duplicates.items()) if n > 1}
    validation = validate(dataset, limit, start, end)
    provenance = {"schema_version": SCHEMA_VERSION, "pipeline_version": PIPELINE_VERSION,
                  "generated_at": now(), "provider": "OpenAlex", "license": "CC0",
                  "docs_verified_on": "2026-12-04", "requested_publications": limit,
                  "scope": {"institution_id": VU, "vumc_id": VUMC, "affiliation_mode": "direct VU; VUMC-only excluded",
                            "from_publication_date": start, "to_publication_date": end,
                            "sort": base["sort"], "work_types": ["article", "review", "preprint"]},
                  "query": base, "paging": "basic", "network_requests_this_run": client.requests,
                  "cache_hits_this_run": client.hits, "sources": client.sources,
                  "exclusions": dict(sorted(exclusions.items())), "validation": validation,
                  "limitations": LIMITATIONS, "manual_review_status": "pending"}
    return dataset, provenance, institutions


def publish(root, dataset, provenance, source_institutions):
    validate(dataset, provenance["requested_publications"],
             provenance["scope"]["from_publication_date"], provenance["scope"]["to_publication_date"])
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".staging-", dir=root))
    final = root / (("expansion-" if provenance.get("sampling") else "pilot-") + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"))
    try:
        for table in ("publications", "researchers", "institutions", "topics", "coauthorships", "quality"):
            filename = stage / (table + ".json")
            write_json(filename, dataset[table], compact=len(dataset["publications"]) > 500)
            if len(dataset["publications"]) > 500 and filename.stat().st_size > 2_000_000:
                compressed = stage / (table + ".json.gz")
                compressed.write_bytes(gzip.compress(filename.read_bytes(), compresslevel=6, mtime=0))
                filename.unlink()  # only an unpublished staging representation
        write_json(stage / "source_institutions.json", source_institutions)
        provenance["file_sha256"] = {p.name: digest(p.read_bytes()) for p in sorted(stage.iterdir())}
        provenance["storage"] = {"format": "JSON with optional gzip tables", "compression_level": 6}
        write_json(stage / "manifest.json", provenance)
        validate_snapshot(stage)
        stage.rename(final)
    except BaseException:
        shutil.rmtree(stage)
        raise
    return final


def validate_snapshot(path):
    path = Path(path)
    manifest = json.loads((path / "manifest.json").read_text())
    tables = ("publications", "researchers", "institutions", "topics", "coauthorships", "quality", "source_institutions")
    filenames = {name: name + (".json" if name + ".json" in manifest["file_sha256"] else ".json.gz") for name in tables}
    require(set(manifest["file_sha256"]) == set(filenames.values()), "missing/unexpected snapshot file hashes")
    for name, expected in manifest["file_sha256"].items():
        require(digest((path / name).read_bytes()) == expected, f"checksum mismatch: {name}")
    def read_table(name):
        raw = (path / filenames[name]).read_bytes()
        return json.loads(gzip.decompress(raw) if filenames[name].endswith(".gz") else raw)
    dataset = {name: read_table(name) for name in (
        "publications", "researchers", "institutions", "topics", "coauthorships", "quality")}
    dataset["schema_version"] = manifest["schema_version"]
    result = validate(dataset, manifest["requested_publications"],
                      manifest["scope"]["from_publication_date"], manifest["scope"]["to_publication_date"])
    require(result == manifest["validation"], "manifest counts differ from data")
    return result
