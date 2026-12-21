"""Year-stratified seeded collection with transactional, resumable checkpoints."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import fcntl
import json
import math
from pathlib import Path
import sqlite3

from . import PIPELINE_VERSION, SCHEMA_VERSION, VU, VUMC
from .client import PipelineError, digest, encode, now, write_json
from .model import affiliation_ids, entity_id, normalize, require, validate
from .pipeline import LIMITATIONS, SELECT, verify_institutions, validate_snapshot


def inventory(client, start, end):
    direct = "authorships.institutions.id:" + VU
    earliest = client.get("/works", {"filter": direct, "sort": "publication_date:asc", "per_page": 1, "select": "id,display_name,publication_date,type"})
    latest = client.get("/works", {"filter": direct, "sort": "publication_date:desc", "per_page": 1, "select": "id,display_name,publication_date,type"})
    eligible = client.get("/works", {"filter": direct + f",type:article|review|preprint,from_publication_date:{start},to_publication_date:{end}", "group_by": "publication_year", "per_page": 100})
    require(not eligible.get("meta", {}).get("timed_out"), "inventory query timed out")
    years = {int(g["key"]): g["count"] for g in eligible["group_by"] if str(g["key"]).isdigit()}
    require(sum(years.values()) == eligible["meta"]["count"], "year inventory is incomplete")
    return {"checked_at": now(), "institution_id": VU, "all_types_direct_count": earliest["meta"]["count"],
            "earliest_indexed": earliest["results"][0], "latest_indexed": latest["results"][0],
            "window_eligible_count": eligible["meta"]["count"], "window": [start, end],
            "available_by_year": years, "note": "Direct-affiliation default OpenAlex corpus; all-types inventory can include future-dated records. Not an institutional audited publication total."}


def allocate(limit, capacities):
    require(type(limit) is int and 1 <= limit <= 10000, "expansion bound must be 1–10000")
    require(sum(capacities.values()) >= limit, "insufficient source works across requested years")
    quotas = {year: 0 for year in sorted(capacities)}
    remaining = limit
    while remaining:
        for year in quotas:
            if quotas[year] < capacities[year] and remaining:
                quotas[year] += 1
                remaining -= 1
    return quotas


def candidate(client, work, year):
    wid = entity_id(work.get("id"), "W")
    if not wid:
        return None, "invalid_work_id"
    authorships = work.get("authorships") or []
    count = work.get("authors_count")
    if work.get("is_authors_truncated") or len(authorships) >= 100 or isinstance(count, int) and count > len(authorships):
        work = client.get("/works/" + wid.rsplit("/", 1)[1])
        require(entity_id(work.get("id"), "W") == wid, "singleton work ID mismatch")
    if VU not in affiliation_ids(work):
        return None, "no_explicit_vu_affiliation"
    if work.get("type") not in {"article", "review", "preprint"}:
        return None, "out_of_scope_work_type"
    try:
        validate(normalize([work]), 1, f"{year}-01-01", f"{year}-12-31")
    except PipelineError:
        return None, "invalid_record"
    return work, None


def collect_expansion(client, *, checkpoint_root, limit=10000, start="2010-01-01", end="2025-12-31", seed=20261204, progress=None):
    try:
        first, last = date.fromisoformat(start), date.fromisoformat(end)
        if first > last or first.month != 1 or first.day != 1 or last.month != 12 or last.day != 31 or last >= date.today():
            raise ValueError
    except (ValueError, TypeError):
        raise PipelineError("Expansion requires ordered, complete calendar years ending before the current year.") from None
    require(last.year - first.year < 100, "use at most 100 annual strata per expansion")
    config = {"limit": limit, "start": start, "end": end, "seed": seed, "select": SELECT, "version": 1}
    token = digest(encode(config))[:24]
    root = Path(checkpoint_root) / token
    root.mkdir(parents=True, exist_ok=True)
    with (root / "run.lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise PipelineError("This expansion is already running; do not start a second copy.") from None
        db = sqlite3.connect(root / "checkpoint.sqlite3")
        try:
            db.executescript("CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, year INTEGER NOT NULL, body TEXT NOT NULL, hash TEXT NOT NULL); CREATE TABLE IF NOT EXISTS pages(year INTEGER, page INTEGER, PRIMARY KEY(year,page)); CREATE TABLE IF NOT EXISTS sources(key TEXT PRIMARY KEY,body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS exclusions(reason TEXT PRIMARY KEY,n INTEGER NOT NULL);")
            institutions = verify_institutions(client)
            survey_path = root / "inventory.json"
            if survey_path.exists():
                survey = json.loads(survey_path.read_text())
            else:
                survey = inventory(client, start, end)
                write_json(survey_path, survey)
            capacities = {int(y): n for y, n in survey["available_by_year"].items()}
            require(all(first.year <= y <= last.year for y in capacities), "inventory year outside scope")
            quotas = allocate(limit, capacities)
            write_json(root / "plan.json", {**config, "quotas": quotas})
            for year, quota in quotas.items():
                if not quota:
                    continue
                pool = min(10000, capacities[year], max(quota + 100, quota * 2))
                params = {"filter": f"authorships.institutions.id:{VU},publication_year:{year},type:article|review|preprint", "sample": pool, "seed": seed, "per_page": 100, "select": SELECT}
                for page in range(1, math.ceil(pool / 100) + 1):
                    n = db.execute("SELECT count(*) FROM records WHERE year=?", (year,)).fetchone()[0]
                    if n >= quota:
                        break
                    if db.execute("SELECT 1 FROM pages WHERE year=? AND page=?", (year, page)).fetchone():
                        continue
                    response = client.get("/works", {**params, "page": page})
                    rows = response.get("results")
                    require(isinstance(rows, list) and not response.get("meta", {}).get("timed_out"), "invalid/incomplete source page")
                    # Only anonymous singleton completion is prefetched. The shared
                    # client reserves requests serially at <=5/s, even across workers.
                    if hasattr(client, "key") and not client.key:
                        full_ids = {entity_id(w.get("id"), "W") for w in rows[:quota - n]
                                    if w.get("is_authors_truncated") or len(w.get("authorships") or []) >= 100}
                        with ThreadPoolExecutor(max_workers=4) as executor:
                            list(executor.map(lambda wid: client.get("/works/" + wid.rsplit("/", 1)[1]), sorted(i for i in full_ids if i)))
                    with db:
                        for row in rows:
                            work, reason = candidate(client, row, year)
                            if reason:
                                db.execute("INSERT INTO exclusions VALUES(?,1) ON CONFLICT(reason) DO UPDATE SET n=n+1", (reason,))
                                continue
                            wid = entity_id(work["id"], "W")
                            payload = json.dumps(work, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
                            inserted = db.execute("INSERT OR IGNORE INTO records VALUES(?,?,?,?)", (wid, year, payload, digest(payload.encode()))).rowcount
                            n += inserted
                            if not inserted:
                                db.execute("INSERT INTO exclusions VALUES('duplicate_work_id',1) ON CONFLICT(reason) DO UPDATE SET n=n+1")
                            if n >= quota:
                                break
                        db.execute("INSERT INTO pages VALUES(?,?)", (year, page))
                        for source in client.sources:
                            db.execute("INSERT OR IGNORE INTO sources VALUES(?,?)", (source["cache_file"], json.dumps(source)))
                    if progress:
                        progress({"year": year, "accepted": n, "target": quota, "page": page, "total": db.execute("SELECT count(*) FROM records").fetchone()[0]})
                    if not rows:
                        break
                require(n >= quota, f"year {year} exhausted its bounded candidate pool; checkpoint retained")
            records = db.execute("SELECT body,hash FROM records ORDER BY id").fetchall()
            require(len(records) == limit, "checkpoint does not match requested count")
            require(all(digest(body.encode()) == hashed for body, hashed in records), "checkpoint record checksum mismatch")
            raw = [json.loads(body) for body, _ in records]
            dataset = normalize(raw)
            dois = Counter(w.get("doi", "").lower() for w in raw if w.get("doi"))
            dataset["quality"]["duplicate_dois"] = {d: n for d, n in sorted(dois.items()) if n > 1}
            validation = validate(dataset, limit, start, end)
            actual = dict(sorted(Counter(w["publication_year"] for w in dataset["publications"]).items()))
            require(actual == quotas, "stratum counts do not match sampling plan")
            saved_sources = {s["cache_file"]: s for (body,) in db.execute("SELECT body FROM sources") for s in [json.loads(body)]}
            saved_sources.update({s["cache_file"]: s for s in client.sources})
            provenance = {"schema_version": SCHEMA_VERSION, "pipeline_version": PIPELINE_VERSION, "generated_at": now(), "provider": "OpenAlex", "license": "CC0", "docs_verified_on": "2026-12-05", "requested_publications": limit,
                "scope": {"institution_id": VU, "vumc_id": VUMC, "affiliation_mode": "direct VU; VUMC-only excluded", "from_publication_date": start, "to_publication_date": end, "sort": "seeded random within each year", "work_types": ["article", "review", "preprint"]},
                "sampling": {"strategy": "year-stratified-seeded", "seed": seed, "quotas": quotas, "actual_by_year": actual, "inventory": survey},
                "query": {"per_page": 100, "sample_pool": "min(available, max(quota+100, 2*quota), 10000)", "select": SELECT}, "paging": "bounded basic pages within seeded annual samples; no cursor needed",
                "checkpoint": token, "network_requests_this_run": client.requests, "cache_hits_this_run": client.hits, "estimated_free_allowance_usd_this_run": client.estimated_cost_usd,
                "sources": sorted(saved_sources.values(), key=lambda s: s["cache_file"]), "exclusions": dict(db.execute("SELECT reason,n FROM exclusions")), "validation": validation,
                "limitations": ["Equal-year seeded sample, not a complete ecosystem, disciplinary census or institutional output trend. Metadata quality exclusions can bias inclusion."] + LIMITATIONS[1:], "manual_review_status": "pending"}
            write_json(root / "complete.json", {"validation": validation, "sampling": provenance["sampling"]})
            return dataset, provenance, institutions
        finally:
            db.close()


def activate(project_root, snapshot):
    root, snapshot = Path(project_root).resolve(), Path(snapshot).resolve()
    require(snapshot.parent == root / "data/processed", "activation path must be a project snapshot")
    validate_snapshot(snapshot)
    pointer = root / "data/active.json"
    previous = json.loads(pointer.read_text())["snapshot"] if pointer.exists() else "pilot-20261204T154929495326Z"
    write_json(pointer, {"snapshot": snapshot.name, "previous_snapshot": previous, "activated_at": now()})
