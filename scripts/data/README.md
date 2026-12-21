# Research data pipeline

## Full direct-VU corpus (in progress)

`python3 scripts/data/collect.py --full` resumes all indexed work types/dates through documented cursor paging, 100 records/page. This is separate from the sampled expansion. It writes only ignored `data/raw/full-corpus/` and the existing raw response cache. An activated free key is required after the first page; no basic-page partition workaround is implemented. Register/activate a free account at https://openalex.org and obtain its key at https://openalex.org/settings/api. Do not purchase credits or paste keys into chat. From the project root in macOS zsh, use this single command (input is hidden and is not placed in shell history):

```sh
read -rs 'OPENALEX_API_KEY?Activated free OpenAlex key: ' && echo && export OPENALEX_API_KEY && python3 scripts/data/collect.py --full; unset OPENALEX_API_KEY
```

Rerun after a quota/pacing stop or interruption; accepted pages and cached requests are retained. New accounts may need to wait after their first $0.10 of free usage. The collector never purchases anything. Each list page rechecks that the account has a free budget, no prepaid balance and sufficient remaining allowance; paid/unverifiable keys are refused. Conservative list allowance limits are $0.25/invocation and a persistent $0.50/UTC day across resumptions; retries reserve allowance too. Use one approved free key, not account/IP rotation.

SQLite transactions atomically store normalized per-work evidence, aliases/ORCIDs, publication-time affiliation postings, topics, pair/work evidence, exclusions, source references and the next cursor. Name search uses SQLite FTS5 token-prefix matching with Unicode diacritic normalization; IDs/ORCIDs have indexed lookups. Consortium bylines retain the existing 100-author pairwise cap. The run lock rejects concurrent collectors. Terminal count drift or rejected records changes status to `needs_reconciliation`, never complete. `--max-full-pages N` provides a bounded checkpoint run; partial runs exit 2. No `--activate`, sampling, refresh or date overrides are accepted in full mode.

```sh
python3 scripts/data/collect.py --full-status
python3 scripts/data/collect.py --researcher-query 'researcher name'
```

This is a download/search-index checkpoint, **not yet an application snapshot**. The website and intelligence engine retain the validated 10,000-work fallback until corpus completion, global reconciliation, an application adapter and full-scale performance validation are finished. No automatic activation or Git staging occurs. Full-corpus status/methods/storage: [FULL_CORPUS.md](../../docs/FULL_CORPUS.md).

## 10,000-work expansion

```sh
env -u OPENALEX_API_KEY python3 scripts/data/collect.py --expand --activate
```

Run from the project root. This explicitly uses anonymous free allowance. Defaults: **10,000 unique works, 625 per year in 2010–2025**, seeded random sampling (`--seed 20261204`), article/review/preprint, direct VU byline evidence. No `sort` is combined with OpenAlex `sample`. Up to 100 records per page; each annual candidate pool is bounded below the 10,000 basic-paging limit. Cursor continuation is not needed for this sampling design. Full institutional harvesting is a different task and would require appropriate pagination/access.

Rerun the identical command after interruption. Transactional SQLite pages/accepted records/checksums in ignored `data/raw/expansion/` and versioned OpenAlex cache envelopes preserve progress. A run lock rejects duplicate collectors. An interrupted page is replayed from cache; completed pages/years are skipped. Do not delete caches/checkpoints. Do not use `--refresh` on a partial expansion; use a new seed for a separately identified new sample. `--offline --expand` replays a completed collection without network access.

Each candidate is checked before acceptance; incomplete authorships receive free singleton completion. Anonymous completion can prefetch four independent singleton records; a shared request lock enforces at most five request starts/sec across all threads. List pages and acceptance remain ordered. Missing IDs/invalid records are rejected, stable author/work IDs drive deduplication, and ORCID/DOI conflicts remain review items. Consortium bylines remain intact while pairwise cliques above 100 resolved authors remain omitted.

The collector stops at a conservative **$0.02 free-allowance list-request budget per invocation** and 2,000 total attempts; keyless usage cannot spend account prepaid credits. It never buys credits or falls back to paid services. Approximately 112 data pages plus three inventory calls consume $0.0115 of free allowance; singleton completion is free. Retries/replacement pages and other IP traffic can affect the remaining daily allowance. Quota errors stop and retain progress. Existing free-key safety checks remain in effect if a key is deliberately supplied instead.

Publication is atomic into a new immutable `data/processed/expansion-TIMESTAMP/`, with compact JSON (tables above 2 MB use lossless gzip), stored-byte hashes, quotas, actual per-year counts, source inventory, exclusions and provenance. Exact count, full schema, byline identity and all edge evidence are revalidated before activation. `--activate` writes `data/active.json`, retaining the previous pointer; it never edits an existing snapshot. Restart the development app (or rebuild production) after changing the active dataset.

To roll back without collection: `python3 scripts/data/collect.py --activate-snapshot data/processed/pilot-20261204T154929495326Z`. The pilot remains a recovery checkpoint and test fixture.

Current verified docs: [authentication](https://help.openalex.org/api/authentication/), [costs](https://help.openalex.org/access/example-costs/), [paging](https://help.openalex.org/api/paging/), [seeded samples](https://help.openalex.org/api/llm-quick-reference/). As checked in this milestone: keyless $0.10/day and 10 requests/sec; free account $1/day and 30/sec; filtered lists/group counts $0.0001/call; singleton reads free. Paid accounts/prepaid balances are rejected by the optional-key guard. Do not create multiple accounts, evade quotas, disable TLS or rotate IPs to bypass access limits. If HTTPS/DNS is blocked, allow normal outbound access to `api.openalex.org` and run the single command above locally; no bypass is implemented.

## Original 500-work pilot


Python 3.10+; standard library only. Run commands from the project root. No pip install, API key, or frontend changes are needed for the basic 500-work pilot.

```sh
npm run test:data
python3 scripts/data/collect.py --limit 500 --from-date 2024-01-01 --to-date 2026-12-04
```

For later snapshots choose an explicit `--to-date`. Defaults are 500 works, January 2024 through the current UTC date, newest first. The pilot accepts articles, reviews, and preprints with **direct Vanderbilt University affiliation**. Shared VU/VUMC works remain labeled; VUMC-only and child-only affiliations are excluded.

Successful runs print a new `data/processed/pilot-<UTC timestamp>/` directory. Runs fail rather than publish fewer than the requested count. They may need extra pages for duplicates/rejected records. Existing snapshots are never overwritten.

```sh
# Replace the final path with the directory printed by a successful run.
npm run data:validate -- data/processed/pilot-TIMESTAMP
# Reproduce from cached responses without any network requests.
python3 scripts/data/collect.py --offline --limit 500 --from-date 2024-01-01 --to-date 2026-12-04
```

Cache entries live in ignored `data/raw/openalex/`, keyed by public request URL, with checksums, UTC retrieval timestamps, and versioned raw envelopes. Cache hits do not expire automatically; `--refresh` explicitly retrieves new versions and preserves old envelopes. Preserve the cache if exact offline replay is required. An interrupted run can be resumed with the same options; it reuses completed requests. Offline replay regenerates run timestamps, not byte-identical manifests.

## If network access is blocked

The original initialization environment could not resolve `api.openalex.org`. Do not disable TLS or bypass sandbox rules. Open a network-enabled terminal on your computer, `cd` into the project folder, then run the collection command above. If using a managed network, allow outbound DNS resolution and HTTPS TCP 443 to **api.openalex.org**, or ask the administrator to enable that access. Verify reachability with `curl --connect-timeout 10 https://api.openalex.org/institutions/I200719446`.

## Optional free credentials

Basic page-based collection supports 500 records without a key under current documented rules. If OpenAlex instead returns 401/403, create/activate a free account at https://openalex.org and copy your key from https://openalex.org/settings/api. Do not buy credits or a plan. To supply it in macOS zsh without recording the value in shell history:

```sh
read -rs 'OPENALEX_API_KEY?Paste free OpenAlex key: '; echo
export OPENALEX_API_KEY
python3 scripts/data/collect.py --limit 500 --from-date 2024-01-01 --to-date 2026-12-04
unset OPENALEX_API_KEY
```

Do not paste the key into chat or source files. Python reads the shell environment, **not** `.env.local`. The client uses an authorization header, never query-string credentials. It rejects account keys with paid/prepaid budgets or unverifiable free allowance. Rate-limit/account responses containing credentials are never saved. With no key, requests cannot draw from an account's prepaid balance; unset an existing key to use keyless collection.

## Limits and validation

The original pilot issues serial network calls at at most 5 requests/second, with 30-second timeouts, up to 3 retries for transient errors, and a 650-attempt hard cap including retries and identity lookups. Basic paging is capped at 10 pages by default (maximum 100, within 10,000 results); the requested output bound cannot exceed 500. Quota errors stop immediately; only an explicitly identified per-second 429 is retried. No paid fallback exists.

Truncated list authorships are fetched from the free singleton endpoint before inclusion. Full authorships are retained; pairwise coauthorship expansion stops above 100 resolved authors and records omissions. Missing author IDs remain unresolved, never guessed from names. Tests use clearly marked toy doubles in temporary test directories, never published as research data.

HTTP failures print the status, request URL, and API response with configured keys, credential fields, bearer tokens, and credential-bearing URLs redacted. Error bodies are not cached. Diagnostic output is bounded; oversized bodies are omitted and long sanitized messages are truncated. A 400 is not retried. The snapshot-only `authors_count` field must not be included in API `select`; the pipeline derives that normalized count from complete authorships. Retrying the corrected query needs no `--refresh` or cache deletion.

`npm run validate` includes the offline Python suite plus existing app checks. `--validate SNAPSHOT` verifies file hashes, counts, date range, IDs, affiliation scope, graph references, edge evidence/weights, and researcher backreferences without network access. Review real source records manually before publishing a successful snapshot. See [methodology](../../docs/DATA_METHODOLOGY.md) and [JSON contract](../../docs/DATA_SCHEMA.md).


### Offline application projection (no network or activation)

```sh
python3 scripts/data/build_application.py
```

Requires the reconciled local full-corpus SQLite ledger and audit overlay. Creates a separate immutable `corpus-*` database, full-index search and bounded analytical summaries, retaining all prior snapshots. It never changes `data/active.json`. Validate with `VANDYGENOME_SNAPSHOT=<new corpus basename> npm run validate`, then production browser/server benchmarks before authorized pointer activation. This is distinct from source JSON `collect.py --validate`. See `docs/CORPUS_APPLICATION.md` for requirements and rollback.


### Bounded recent-publication updates (no full download)

`python3 scripts/data/update.py --days 90 --prepare` collects/resumes an overlapping publication-date window and prepares a separately validated candidate; it does not activate it or schedule anything. With no key, official basic paging is restricted to <=10,000 results; an optional activated free-only/no-prepaid key enables cursor paging. Paid creation/update-date sync filters/sorts are rejected before network/cache use. This is recent-publication discovery, not complete weekly change tracking. Run `python3 scripts/data/prepare_latest.py` to build the local publication index for an existing validated corpus.

Commands, free budgets, scope gaps, provenance/date semantics, validation/promotion/recovery, disk costs and disabled remote timer templates: **[RESEARCH_FRESHNESS.md](../../docs/RESEARCH_FRESHNESS.md)**. No external scheduler is enabled; no paid services or cache deletion.
