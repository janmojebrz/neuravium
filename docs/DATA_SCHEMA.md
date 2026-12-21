# Research JSON contract — 1.0.0

Successful collection creates immutable `data/processed/pilot-<UTC timestamp>/` or `expansion-<UTC timestamp>/`. IDs use canonical `https://openalex.org/<typed ID>` strings; missing values remain null/empty. The active snapshot is selected by `data/active.json`, independently of immutable manifests. The original pilot remains a regression/recovery fixture.

Tables are UTF-8 JSON; large expansion tables may be stored as `<table>.json.gz` with lossless gzip. `file_sha256` names exactly seven stored table files and hashes their stored bytes before decompression. The semantic tables below and schema version remain unchanged. Loaders resolve the manifest's representation; do not assume all files end in `.json`. The browser uses equivalent short IDs and edge tuples.

| File | Contract |
| --- | --- |
| `publications.json` | Array of unique W-ID records: `id`, nullable `doi`/`title`, `publication_date` (ISO date), matching `publication_year`, `type`, nullable nonnegative `cited_by_count`, outgoing `referenced_work_ids`, nullable source `updated_date`, `authors_count`, `is_authors_truncated`, `has_vumc_affiliation`, `authorships`, `topics`, nullable `primary_topic_id` |
| `researchers.json` | Array of unique A-ID nodes: `id`, observed `display_names`, `orcids`, `publication_ids`, `institution_ids`; the last two are exact unions of authorship evidence in this snapshot |
| `institutions.json` | Unique I-ID nodes observed in bylines: `id`, nullable `display_name`, `ror`, `country_code`, `type` |
| `topics.json` | Unique T-ID nodes: `id`, nullable `display_name`, and source `subfield`, `field`, `domain` objects (nullable, with source ID/name) |
| `coauthorships.json` | Array of undirected edges: canonical lexical-order A-ID `source`/`target`, positive integer `weight`, sorted distinct `publication_ids`; no self-loops or inferred links |
| `quality.json` | Missing/unresolved-field `counts`, `orcid_conflicts` mapping one ORCID to multiple A-IDs, `duplicate_dois` mapping normalized DOI to count, and `pairwise_omitted_publication_ids` |
| `source_institutions.json` | Original API singleton records for VU and VUMC, rechecked against documented name/ROR/ID; distinct from institutions observed in the sample |
| `manifest.json` | `schema_version`, `pipeline_version`, `generated_at` UTC, provider/license, docs verification date, requested count, `scope`, original public `query`, paging mode, request/cache-hit counts, `sources`, `exclusions`, `validation`, `limitations`, `manual_review_status`, `file_sha256` |

An authorship contains nullable `researcher_id`, nullable source `raw_author_name`/`author_position`/`is_corresponding`, and resolved `institution_ids`. An unresolved byline is retained with `researcher_id: null`; no name-derived ID is generated. A work topic contains `topic_id` and nullable score in [0,1]. Primary topics must be present in the work's topics.

`authors_count` is a normalized count derived from complete returned authorships when absent in API JSON; it is not requested through `select` (OpenAlex documents it as snapshot-only). List records flagged as truncated, reporting a larger count, or containing at least 100 authorships are refetched through the singleton endpoint before normalization. A supplied source count is still checked against the represented byline. Source JSON in the raw cache remains unmodified.

Each manifest source records public `url`, original `retrieved_at` UTC, `response_sha256`, usage headers, and a `cache_file` path relative to `data/raw/openalex/`. Corresponding cached envelopes retain the original response; `versions/` files preserve old responses across refreshes. File hashes detect accidental changes, not malicious modification of both data and manifest.

All internal IDs resolve within the snapshot except outgoing citation targets, which may refer to unsampled works, and source topic-hierarchy IDs. A future network viewer can use researchers as nodes/coauthorships as weighted links or publications/authorships as a bipartite graph, including consortium records omitted from pairwise expansion. Graph counts describe only this sample, never total institutional output or employment.

Executable validation lives in `scripts/data/vandy_pipeline/model.py` and `pipeline.py`; no JSON-schema validation dependency is required. Run `npm run data:validate -- <snapshot-directory>` after copying or before consuming a snapshot. Source/model structure changes require a schema-version review.

## Derived application contracts

These are public projections, not source-schema changes. `/api/genome` returns the complete compact graph for small snapshots; above 2,000 works it explicitly returns `windowed: true` and a default bounded view. `/api/genome/view` returns `{data, eligible, totalLinks}` with at most 800 nodes/2,400 edges, global coverage, and empty top-level publication/topic/institution tables. Those missing window tables do not imply missing source evidence. `/api/genome/search?q=` searches all source identities and returns at most ten name/ID/ORCID matches. `/api/genome/profile/:id` returns all sampled publications and incident pairwise coauthor records for that identity, with topic/institution evidence. Invalid/unknown IDs return 400/404.

`/api/observatory` contains snapshot/coverage, primary-topic fields/papers/topics, byline collaborations, date bins, evidence-bearing Discovery suggestions and sourced geography with unmapped counts. `resolution` is `day` for short spans or `year` beyond two years; bins preserve actual sampled counts. Coverage includes optional `sampling` metadata. Exact contracts: `src/lib/{genome,observatory}/types.ts`; semantics: [VISUALIZATION.md](VISUALIZATION.md). Lists reveal evidence in batches without discarding underlying records.

Expansion manifests additionally record `sampling` (strategy, seed, annual quotas/actual counts and source inventory), resumable `checkpoint` fingerprint, conservative per-invocation free-allowance estimate and `storage` format. The compressed expansion records `representation_of` its retained plain-JSON recovery; decoded normalized tables were compared byte-for-byte. The pointer records active/previous snapshot and activation UTC.

Separate `data/reference/institution_locations.json` version 1 holds `verified_on`, scope and `locations`: short institution ID, exact source name/country, finite latitude/longitude, precision, source label and HTTPS source URL. Only matching snapshot identities appear on the globe. Invalid coordinates fail validation; missing/mismatched identities remain unmapped. It makes no claim of complete geocoding.

## Intelligence projection — 1.0.0

`GET /api/intelligence` is an additive derived contract, not a normalized-source schema change. It returns `snapshot`, `version`, `scope`, explicit `methods`, bounded `connections`/`similar` pairs (shared topics, score and evidence per person), `connectors` (field distribution, rank/balance and observed witness papers), primary-field/topic `concentrations`, supported/declined `trends` with two windows and source evidence, `international` union/country shares, and default `mentors`. All evidence IDs resolve to existing publications; no relationship is inserted into the observed graph.

Mentor queries use `mode=mentors&q=<topic keywords>&field=<dominant field or all>`, returning total, normalized query scope, recent-window start and at most 20 leads with direct-VU publication evidence. Invalid modes/fields or queries longer than 128 characters return 400. Exact types: `src/lib/intelligence/types.ts`; formulas, thresholds and exclusions: [INTELLIGENCE.md](INTELLIGENCE.md). Legacy `atlas.discovery` remains compatible but is not the new Discovery UI's source.


## Corpus application projection — corpus-app-2

The source normalization contract above is unchanged. Each `data/processed/corpus-*/manifest.json` records source size/mtime, projection SHA-256, pinned `as_of`, acceptance/evidence counts, quarantine/future records, fallback, build duration and SQLite check. `app.sqlite3` contains `publications`, `people`, Unicode FTS aliases, ORCIDs, bylines, topic/institution/country postings, weighted pair evidence, classified field-pair evidence, mentor-topic-work postings and bounded metadata summaries. Source full IDs become short IDs in application tables; field IDs retain their existing full-ID contract. Names are aliases, never merge keys.

`coverage.corpus` separates accepted/eligible/quarantined/future/harvested counts, as-of date and pair/work evidence. Genome coverage counts accepted records; atlas/intelligence denominators count only eligible dated records. Optional `future` on profile/evidence papers is derived from publication date versus pinned as-of date.

`POST /api/evidence` accepts `kind` (`ids`, `field`, `topic`, `date`, `country`, `international`, `institution`, `collaboration`), selector IDs, optional year/field/chord-within, offset and limit (0–50). Explicit ID requests allow at most 10,000 work IDs. Returns `{papers,total}` with deterministic date-descending, ID ordering. A zero limit retrieves only the exact denominator. Topics use primary classification for concentrations; similarity/mentor evidence uses the source's complete topic list. Quarantined records never enter application tables.


## Compliance annotations

Public researchers optionally carry `identityReview` (`unverified` or `reported-orcid-conflict`), derived from preserved quality flags, never independent identity certification. An explicit serializer copies only approved public identity/evidence fields. Profiles/paged evidence may carry `type`, read from the immutable normalized source through a bounded read-only lookup. Source type `retraction` means a source-classified notice; it is not an `is_retracted` finding about another work. The latter field was not normalized and is not invented.

`atlas.geography.attribution` carries source names, terms and licence/source URLs for the unchanged mixed-source coordinate reference. These additive presentation/rights annotations do not change source schema, identities, counts, scores, dates, coordinates or active snapshot. Raw caches and private rights-case evidence are not public contracts.


## Freshness additions

Updated projections remain `corpus-app-2`, with counts derived from their source rather than fixed baseline constants. Optional `publication_metadata(id,type,source_created,source_updated,observed,verified)` distinguishes publication date from source creation/update and local first observation/checking. Missing historical timestamps stay null. Manifest `freshness` records bounded publication window, source-check timestamp, run/baseline IDs, limitations and disabled scheduling. Source recovery forks add `work_freshness`, before/after `update_audit` hashes and affected-ID checkpoints; legacy schemas remain readable.

A separate `data/indexes/<snapshot>/latest.sqlite3` (Git-excluded) stores eligible publication FTS text and date/discipline indexes, with projection/checksum manifest binding. `GET /api/latest` accepts q (<=128 chars), field, days (7/30/90/365/0 for all history), order (newest/oldest), offset (0–10000) and limit (1–50; default25). Returns `{snapshot,query,total,papers,freshness}`. Papers include title/date/discipline/type/DOI, <=8 researcher-ID/name/work-specific-affiliation previews, total source-ID count and nullable indexing/source-update/local-observation/check timestamps. It never exposes raw source envelopes. `GET /api/freshness` supplies active coverage and a whitelist of last-attempt state; unactivated candidates do not change active counts or freshness. Publication, source-index and local dates are never interchangeable.
