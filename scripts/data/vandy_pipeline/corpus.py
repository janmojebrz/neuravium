"""Disk-backed direct-VU corpus harvest. Never activates an incomplete corpus."""
from datetime import datetime, timezone
from contextlib import closing
import fcntl
import json
from pathlib import Path
import sqlite3
import unicodedata

from . import VU, VUMC
from .client import PipelineError, digest, now, write_json
from .model import entity_id, normalize, validate, require
from .pipeline import SELECT, verify_institutions

SCHEMA = """
CREATE TABLE IF NOT EXISTS state(key TEXT PRIMARY KEY,body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS works(id TEXT PRIMARY KEY,date TEXT,year INTEGER,type TEXT,body TEXT NOT NULL,hash TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS works_year ON works(year);
CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY,vu INTEGER NOT NULL,vumc INTEGER NOT NULL,external INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS names(id TEXT,name TEXT,search TEXT,PRIMARY KEY(id,name));
CREATE INDEX IF NOT EXISTS names_search ON names(search,id);
CREATE VIRTUAL TABLE IF NOT EXISTS names_fts USING fts5(id UNINDEXED,name,tokenize='unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS orcids(id TEXT,orcid TEXT,PRIMARY KEY(id,orcid));
CREATE INDEX IF NOT EXISTS orcid_lookup ON orcids(orcid,id);
CREATE TABLE IF NOT EXISTS bylines(work TEXT,person TEXT,vu INTEGER,vumc INTEGER,PRIMARY KEY(work,person));
CREATE INDEX IF NOT EXISTS bylines_person ON bylines(person,work);
CREATE TABLE IF NOT EXISTS entities(id TEXT PRIMARY KEY,kind TEXT,body TEXT);
CREATE TABLE IF NOT EXISTS topics(work TEXT,topic TEXT,PRIMARY KEY(work,topic));
CREATE INDEX IF NOT EXISTS topics_topic ON topics(topic,work);
CREATE TABLE IF NOT EXISTS edges(source TEXT,target TEXT,work TEXT,PRIMARY KEY(source,target,work));
CREATE INDEX IF NOT EXISTS edges_target ON edges(target,source,work);
CREATE TABLE IF NOT EXISTS rejected(id TEXT PRIMARY KEY,reason TEXT);
CREATE TABLE IF NOT EXISTS sources(hash TEXT PRIMARY KEY,body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pages(cursor TEXT PRIMARY KEY,next TEXT,rows INTEGER,retrieved TEXT);
"""


def search_key(value):
    return "".join(c for c in unicodedata.normalize("NFKD", value).casefold() if not unicodedata.combining(c))


def reserve_daily(path, cost, cap=.5):
    """Persistent conservative allowance reservation, including failed attempts/retries."""
    if not cost:
        return
    with closing(sqlite3.connect(path)) as ledger, ledger:
        ledger.execute("CREATE TABLE IF NOT EXISTS usage(day TEXT PRIMARY KEY,units INTEGER)")
        ledger.execute("BEGIN IMMEDIATE")
        day = datetime.now(timezone.utc).date().isoformat()
        spent = ledger.execute("SELECT units FROM usage WHERE day=?", (day,)).fetchone()
        units = round(cost * 10000)
        require((spent[0] if spent else 0) + units <= round(cap*10000), f"Daily safety allowance reached (${cap:.2f} free allowance). Resume after UTC reset; no paid fallback.")
        ledger.execute("INSERT INTO usage VALUES(?,?) ON CONFLICT(day) DO UPDATE SET units=units+excluded.units", (day, units))


def state(db, key, default=None):
    row = db.execute("SELECT body FROM state WHERE key=?", (key,)).fetchone()
    return json.loads(row[0]) if row else default


def save(db, key, value):
    db.execute("INSERT OR REPLACE INTO state VALUES(?,?)", (key, json.dumps(value)))


def accept(db, source):
    wid = entity_id(source.get("id"), "W")
    require(wid is not None, "Source returned an invalid work ID; page not checkpointed")
    if db.execute("SELECT 1 FROM works WHERE id=? UNION SELECT 1 FROM rejected WHERE id=?", (wid, wid)).fetchone():
        return
    try:
        data = normalize([source])
        validate(data, 1)
    except PipelineError as error:
        db.execute("INSERT INTO rejected VALUES(?,?)", (wid, str(error)))
        return
    work = data["publications"][0]
    body = json.dumps(work, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    db.execute("INSERT INTO works VALUES(?,?,?,?,?,?)", (wid, work["publication_date"], work["publication_year"], work["type"], body, digest(body.encode())))
    for p in data["researchers"]:
        vu, vumc = int(VU in p["institution_ids"]), int(VUMC in p["institution_ids"])
        external = int(any(i not in (VU, VUMC) for i in p["institution_ids"]))
        db.execute("INSERT INTO people VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET vu=max(vu,excluded.vu),vumc=max(vumc,excluded.vumc),external=max(external,excluded.external)", (p["id"], vu, vumc, external))
        for name in p["display_names"]:
            inserted = db.execute("INSERT OR IGNORE INTO names VALUES(?,?,?)", (p["id"], name, search_key(name))).rowcount
            if inserted:
                db.execute("INSERT INTO names_fts VALUES(?,?)", (p["id"], name))
        db.executemany("INSERT OR IGNORE INTO orcids VALUES(?,?)", [(p["id"], o) for o in p["orcids"]])
        # Use this work's byline evidence, never a current-appointment inference.
        db.execute("INSERT INTO bylines VALUES(?,?,?,?)", (wid, p["id"], vu, vumc))
    for kind in ("institutions", "topics"):
        for entity in data[kind]:
            db.execute("INSERT OR IGNORE INTO entities VALUES(?,?,?)", (entity["id"], kind, json.dumps(entity)))
    db.executemany("INSERT INTO topics VALUES(?,?)", [(wid, t["topic_id"]) for t in work["topics"]])
    db.executemany("INSERT INTO edges VALUES(?,?,?)", [(e["source"], e["target"], wid) for e in data["coauthorships"]])


def status(db):
    counts = {table: db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] for table in ("works", "people", "bylines", "edges", "rejected", "pages")}
    affiliations = dict(zip(("vu", "vumc_without_vu", "other_external", "unknown"), db.execute("SELECT coalesce(sum(vu),0),coalesce(sum(vumc=1 AND vu=0),0),coalesce(sum(external=1 AND vu=0 AND vumc=0),0),coalesce(sum(vu=0 AND vumc=0 AND external=0),0) FROM people").fetchone()))
    return {"format": "indexed-corpus-1", "updated_at": now(), "state": state(db, "phase", "not_started"), "expected_source_count": state(db, "expected"), "counts": counts,
            "affiliations": affiliations, "years": dict(db.execute("SELECT year,count(*) FROM works GROUP BY year")),
            "complete": state(db, "phase") == "download_complete", "activated": False,
            "note": "Download/index checkpoint, not an application snapshot. Edge rows are distinct pair/work evidence, not distinct pairs. Full corpus activation requires separate scale validation."}


def search(db, query, limit=20):
    key = search_key(query.strip())
    if not key:
        return []
    expression = " AND ".join('"' + word.replace('"', '""') + '"*' for word in key.split())
    rows = db.execute("WITH matches AS (SELECT id FROM names_fts WHERE names_fts MATCH ? UNION SELECT id FROM people WHERE id IN (?,?) UNION SELECT id FROM orcids WHERE orcid=?) SELECT p.id,(SELECT min(name) FROM names n WHERE n.id=p.id) AS name,p.vu,p.vumc FROM people p JOIN matches m ON m.id=p.id ORDER BY p.vu DESC,name,p.id LIMIT ?", (expression, query, "https://openalex.org/" + query, key, min(100, max(1, limit))))
    return [dict(zip(("id", "name", "vu_observed", "vumc_observed"), row)) for row in rows]


def collect_corpus(client, root, *, max_pages=2000, progress=None):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    with (root / "run.lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise PipelineError("A corpus collector is already running") from None
        db = sqlite3.connect(root / "corpus.sqlite3")
        try:
            db.executescript(SCHEMA)
            if not state(db, "fts_ready", False):
                with db:
                    db.execute("INSERT INTO names_fts SELECT id,name FROM names n WHERE NOT EXISTS (SELECT 1 FROM names_fts f WHERE f.id=n.id AND f.name=n.name)")
                    save(db, "fts_ready", True)
            config = {"institution": VU, "select": SELECT, "sort": "publication_date:asc", "per_page": 100, "version": 1, "scope": "all indexed work types/dates, including future metadata"}
            require(state(db, "config", config) == config, "Corpus configuration changed; preserve this checkpoint and choose a separate location")
            with db:
                save(db, "config", config)
            if state(db, "phase") == "download_complete":
                return status(db)
            require(state(db, "phase") != "needs_reconciliation", "Terminal cursor count/validation discrepancy; preserve checkpoint and review rejected records/source drift before activation")
            institutions = verify_institutions(client)
            with db:
                save(db, "institutions", institutions)
            for _ in range(max_pages):
                cursor = state(db, "cursor", "*")
                if cursor != "*" and not client.key and not client.offline:
                    raise PipelineError("Full cursor continuation requires an activated free OPENALEX_API_KEY. First-page/index checkpoint retained. Follow scripts/data/README.md; do not buy credits.")
                if client.key and not client.offline:
                    client.key_checked = False
                    client.check_free_key()  # live free/prepaid safety check before every page
                response = client.get("/works", {"filter": "authorships.institutions.id:" + VU, "select": SELECT, "sort": "publication_date:asc", "per_page": 100, "cursor": cursor})
                rows, meta = response.get("results"), response.get("meta", {})
                require(isinstance(rows, list) and not meta.get("timed_out") and type(meta.get("count")) is int, "Invalid/incomplete source page")
                require("next_cursor" in meta, "Missing cursor metadata; page not checkpointed")
                next_cursor = meta["next_cursor"]
                require(next_cursor is None or isinstance(next_cursor, str) and next_cursor != cursor, "Cursor did not advance")
                with db:
                    if state(db, "expected") is None:
                        save(db, "expected", meta["count"])
                        save(db, "started", now())
                    save(db, "latest_source_count", meta["count"])
                    for source in rows:
                        wid = entity_id(source.get("id"), "W")
                        authors = source.get("authorships") or []
                        count = source.get("authors_count")
                        if source.get("is_authors_truncated") or len(authors) >= 100 or isinstance(count, int) and count > len(authors):
                            require(wid is not None, "Invalid singleton ID")
                            source = client.get("/works/" + wid.rsplit("/", 1)[1])
                            require(entity_id(source.get("id"), "W") == wid, "Singleton identity mismatch")
                        accept(db, source)
                    db.execute("INSERT INTO pages VALUES(?,?,?,?)", (cursor, next_cursor, len(rows), now()))
                    for reference in client.sources:
                        body = json.dumps(reference, sort_keys=True)
                        db.execute("INSERT OR IGNORE INTO sources VALUES(?,?)", (digest(body.encode()), body))
                    save(db, "cursor", next_cursor)
                    accepted = db.execute("SELECT count(*) FROM works").fetchone()[0]
                    rejected = db.execute("SELECT count(*) FROM rejected").fetchone()[0]
                    phase = "partial"
                    if next_cursor is None:
                        phase = "download_complete" if accepted + rejected == meta["count"] == state(db, "expected") and rejected == 0 else "needs_reconciliation"
                    save(db, "phase", phase)
                client.sources.clear()
                report = status(db)
                write_json(root / "status.json", report)
                if progress:
                    progress(report)
                if next_cursor is None:
                    return report
            return status(db)
        finally:
            db.close()
