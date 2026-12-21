#!/usr/bin/env python3
"""Run from the project root: python3 scripts/data/collect.py --help."""

import argparse
from contextlib import closing
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys

from vandy_pipeline.client import Client, PipelineError
from vandy_pipeline.pipeline import collect, publish, validate_snapshot
from vandy_pipeline.expansion import collect_expansion, activate
from vandy_pipeline.corpus import collect_corpus, reserve_daily, status as corpus_status, search as corpus_search
import sqlite3

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description="Collect and validate a free-only, cached OpenAlex publication pilot.")
    parser.add_argument("--limit", type=int, help="Pilot: 1–500. --expand: 1–10000 (default 10000)")
    parser.add_argument("--from-date")
    parser.add_argument("--to-date")
    parser.add_argument("--max-pages", type=int, default=10)
    parser.add_argument("--offline", action="store_true", help="Use only cached responses; never contact the network")
    parser.add_argument("--refresh", action="store_true", help="Explicitly replace cached source responses")
    parser.add_argument("--expand", action="store_true", help="Resume a year-stratified seeded expansion; defaults to 2010–2025")
    parser.add_argument("--seed", type=int, default=20261204)
    parser.add_argument("--activate", action="store_true", help="Activate only after publishing and validating; old snapshots are preserved")
    parser.add_argument("--activate-snapshot", type=Path, help="Validate and activate an existing project snapshot")
    parser.add_argument("--validate", type=Path, metavar="SNAPSHOT", help="Validate an existing snapshot without network access")
    parser.add_argument("--full", action="store_true", help="Resume disk-backed all-types direct-VU corpus harvest; free key needed after first cursor page")
    parser.add_argument("--full-status", action="store_true", help="Inspect the corpus checkpoint without network access")
    parser.add_argument("--researcher-query", help="Search all identities indexed in the corpus checkpoint")
    parser.add_argument("--max-full-pages", type=int, default=2000)
    args = parser.parse_args()
    try:
        corpus_root = ROOT / "data/raw/full-corpus"
        if args.full_status or args.researcher_query is not None:
            with closing(sqlite3.connect(f"file:{corpus_root / 'corpus.sqlite3'}?mode=ro", uri=True)) as db:
                result = corpus_search(db, args.researcher_query) if args.researcher_query is not None else corpus_status(db)
                print(json.dumps(result, indent=2))
            return 0
        if args.full:
            if args.expand or args.refresh or args.activate or args.limit is not None or args.from_date or args.to_date:
                raise PipelineError("--full is a pinned all-types download/index checkpoint; do not combine sampling, refresh, date bounds or activation. Existing app snapshot remains active.")
            if not 1 <= args.max_full_pages <= 10000:
                raise PipelineError("Use 1–10000 pages per invocation")
            corpus_root.mkdir(parents=True, exist_ok=True)
            client = Client(ROOT / "data/raw/openalex", api_key=os.environ.get("OPENALEX_API_KEY"), offline=args.offline,
                            max_requests=100000, max_cost_usd=.25,
                            reserve_request=lambda cost: reserve_daily(corpus_root / "budget.sqlite3", cost))
            result = collect_corpus(client, corpus_root, max_pages=args.max_full_pages,
                                    progress=lambda p: print(json.dumps(p), file=sys.stderr, flush=True))
            print(json.dumps(result, indent=2))
            return 0 if result["complete"] else 2
        if args.validate:
            print(json.dumps(validate_snapshot(args.validate), indent=2))
            return 0
        if args.activate_snapshot:
            activate(ROOT, args.activate_snapshot)
            print("Snapshot activated. Restart the local app; rebuild production before serving.")
            return 0
        client = Client(ROOT / "data/raw/openalex", offline=args.offline, refresh=args.refresh,
                        api_key=os.environ.get("OPENALEX_API_KEY"), max_requests=2000 if args.expand else 650,
                        max_cost_usd=0.02 if args.expand else None)
        if args.expand:
            if args.refresh:
                raise PipelineError("Expansion checkpoints pin cached pages. Use a new seed for a new sample; do not refresh a partial run.")
            dataset, provenance, institutions = collect_expansion(client, checkpoint_root=ROOT / "data/raw/expansion", limit=10000 if args.limit is None else args.limit,
                start=args.from_date or "2010-01-01", end=args.to_date or "2025-12-31", seed=args.seed,
                progress=lambda p: print(json.dumps(p), file=sys.stderr, flush=True))
        else:
            dataset, provenance, institutions = collect(client, limit=500 if args.limit is None else args.limit,
                start=args.from_date or "2024-01-01", end=args.to_date or datetime.now(timezone.utc).date().isoformat(), max_pages=args.max_pages)
        path = publish(ROOT / "data/processed", dataset, provenance, institutions)
        if args.activate:
            activate(ROOT, path)
        print(json.dumps({"snapshot": str(path.relative_to(ROOT)), **provenance["validation"]}, indent=2))
        return 0
    except KeyboardInterrupt:
        print("Collection interrupted. Checkpoints and caches retained; rerun the same command to resume.", file=sys.stderr)
        return 130
    except (PipelineError, OSError, ValueError, KeyError, TypeError, sqlite3.Error):
        # Known errors give actionable messages; schema/unexpected errors never echo data/keys.
        error = sys.exc_info()[1]
        message = str(error) if isinstance(error, PipelineError) else "Input/output or source schema error; no new snapshot published. Check paths and cached JSON."
        print("Pipeline stopped: " + message, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
