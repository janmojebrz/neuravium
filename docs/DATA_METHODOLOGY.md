# Data methodology

## Status

The active snapshot `data/processed/expansion-20261205T034639386550Z` validates as 10,000 real publications, 79,489 source researcher IDs, 7,510 institutions, 2,906 topics and 533,144 pairwise edges. Actual dates: 2010-01-01–2025-12-31, with 625 works per year. The original 500-work newest-first 2026 pilot and a plain-JSON expansion recovery remain immutable and available. All application views use the selected active snapshot. Manual publication/source and identity review remains pending; structural validation does not certify OpenAlex person disambiguation. Tests use explicitly marked toy doubles or real immutable snapshots.

[Expansion report](DATA_EXPANSION.md) records exact inventory, quality gaps, free access and measurements. Normalized JSON is unchanged semantically by optional gzip storage. Activation changes only `data/active.json` after validation.

## Year-stratified expansion

A separate, non-destructive 10,000-work snapshot samples 625 accepted unique works in each complete year 2010–2025. OpenAlex's seeded random `sample`/`seed` is applied independently to direct-VU article/review/preprint annual strata, without sorting. Candidate pools include a bounded replacement reserve; invalid/duplicate records are skipped and exclusions logged. The sample is equal-year balanced, not proportionate to annual output, representative of every discipline, or a full institutional corpus. Yearly counts encode allocation; they establish no growth/decline. The older 500-work 2026 snapshot is retained separately, not silently blended into these years.

Inventory distinguishes the institution summary's `works_count` from the actual direct-affiliation query's count and records source URLs/timestamps. Earliest/latest dates are indexed metadata, not a verified history of Vanderbilt research; future-dated source records are not collected in this historical sample. The manifest records per-year eligible counts and actual quotas, seed, raw cache references and source limitations. Stable OpenAlex IDs remain the deduplication key; DOI/ORCID conflicts are reported, not automatically merged. Manual publisher/source review remains pending unless separately documented.

SQLite checkpoints, cached source envelopes and atomic immutable publication support interruption/replay. Activation changes only a dataset pointer after validation. App projections retain all source records on the server; name/ID/ORCID search covers offscreen researchers. Browser network windows retain bounded actual edges, and profiles load complete sampled publication/incident-coauthorship evidence on demand. No inferred relationship is introduced by indexing or rendering LOD.

## Verified access — 2026-12-04

Current official documentation supersedes older references to 100 requests/second or 200 records/page:

- [Authentication](https://help.openalex.org/api/authentication/): basic requests work without a key. Free activated account keys increase allowance; cursor continuation requires a key. Keyless/free-key limits are 10/30 requests per second. This client stays at 5.
- [Example costs](https://help.openalex.org/access/example-costs/): keyless allowance is $0.10/day; a free account gets $1/day, resetting at midnight UTC. Filtered lists use $0.0001/request of that allowance; singleton lookups are free. Five work pages use $0.0005 of free allowance, plus any replacement pages. No payment is required. Other usage on the IP/account can exhaust its allowance.
- [Paging](https://help.openalex.org/api/paging/): supported page size is 100 and basic paging reaches 10,000 results. The 500-work pilot uses basic pages, not a cursor or authentication workaround.
- [CC0](https://help.openalex.org/data/licenses/): OpenAlex metadata is CC0. Source links and provenance are retained for traceability. Paper full text has separate rights and is not downloaded.

The client has no purchasing, paid-plan, or prepaid fallback. Optional keys require a live free-budget check, no prepaid balance, and at least $0.01 remaining; paid-enabled or unverified keys are rejected. Budget/pacing failures stop, without buying anything.

## Institution identity and scope

| Institution | OpenAlex | ROR | Pilot treatment |
| --- | --- | --- | --- |
| Vanderbilt University | [I200719446](https://openalex.org/institutions/I200719446) | `02vm5rt34` | Direct publication affiliation required |
| Vanderbilt University Medical Center | [I901861585](https://openalex.org/institutions/I901861585) | `05dq2gs74` | Separate entity; alone does not qualify |

Both institution identities were checked on official OpenAlex pages. Each online run rechecks IDs, exact names, and RORs through the API. VUMC is related to VU, not interchangeable with it. We do not use institution lineage expansion. Works with both IDs are retained and labeled `has_vumc_affiliation`; unrelated/external coauthors are retained as external evidence, not called Vanderbilt employees.

## Sampling and processing

Original pilot mode (without `--expand`): exactly 500 unique works, publication date from 2024-01-01 through run-day UTC, ordered newest first, types article/review/preprint. Pin dates for reproducibility. This is a recent-publication pilot, not all Vanderbilt data or a representative cross-discipline sample. No retraction exclusion is applied; inclusion does not endorse findings.

The collector verifies institution identities, fetches up to 100 records/page, replaces duplicate/rejected records using bounded additional pages, and fails if the requested count is not reached. Truncated authorship lists trigger single-work retrieval before affiliation checks. Invalid IDs, dates, out-of-scope works, missing VU affiliation, and validation failures are counted as exclusions. Current source records can shift between pages; cached responses stabilize reruns but cannot freeze the upstream index.

Work/author/institution/topic nodes are keyed by canonical OpenAlex IDs. Researcher names never drive deduplication. ORCIDs and observed name variants remain attached to IDs; ORCID collisions are reported for review, not merged automatically. Duplicate DOIs across distinct work IDs are reported and retained because publication variants require review. Affiliations remain attached to each work's authorships; researcher institution lists are observed unions, not current appointments.

Citation counts and outgoing reference IDs are source metadata at retrieval, not a full citation network. Topic scores/hierarchy are OpenAlex classifications. Null fields remain null; unresolved authorships have no invented researcher node. Coauthorship edges are undirected, use distinct shared-work counts as weights, and carry publication evidence. Papers above 100 resolved authors retain their full authorships but omit pairwise edges to avoid consortium clique expansion; omissions are explicit. OpenAlex singleton authorships can still be capped at 5,000; the graph is not guaranteed complete.

## Provenance, validation, and publication

Ignored raw cache envelopes store public request URLs, UTC retrieval time, response hashes, usage headers, and versioned source JSON. Authorization and quota-account payloads are never stored. Cache entries do not auto-expire; refresh is explicit. Processed snapshots are immutable directories with source institution records, pipeline/schema version, scope, queries, exclusions, quality reports, pending manual-review status, source cache references, and per-file SHA-256 hashes.

Validation checks the exact bound, unique typed IDs, dates/counts, direct VU scope, complete represented authorship counts, foreign keys, author backreferences, topic scores, and weighted edge evidence before publication. Standalone validation also verifies hashes and manifest counts. Incomplete/error runs publish no snapshot and retain successful cached requests.

Before external publication, manually inspect at least five records, including a shared VU/VUMC paper and a consortium paper if present; compare titles, DOI, affiliations, and bylines against OpenAlex and linked publisher pages. Record reviewer/date/evidence in a separate review note without rewriting the immutable snapshot. No manual review is claimed yet. Refresh frequency and wider coverage remain future decisions.

Run instructions, exact network permissions, and optional free-key setup: [pipeline README](../scripts/data/README.md). JSON contracts: [DATA_SCHEMA.md](DATA_SCHEMA.md).

## Observatory derivations — 2026-12-04

These derivations read the active immutable snapshot without altering source JSON. Evolution uses work primary-topic fields; chord and connectome groups use researcher dominant sampled fields, so their totals answer different questions. The earlier landscape representation is retired. Chords and geographic aggregates use full represented bylines, including consortium works omitted from pairwise edges.

Seven separate coordinate references have source URLs, precision and verification date in `data/reference/institution_locations.json`. Two are source OpenAlex city coordinates (VU/VUMC); Toronto and Melbourne use government/official campus references; Imperial, Seoul and Oxford use named OpenStreetMap/GeoNames records checked through Mapcarta. These are representative campus/city locations with mixed datums, not researcher locations. Only five foreign destinations are mapped; 7,503 institutions in the expanded snapshot remain unmapped (1,543 in the original pilot). Full country-code aggregates remain available independently. Coordinate-source checks do not constitute manual publication review.

Discovery ranks cross-field VU researcher pairs by IDF-weighted source-topic-set Jaccard, requires two shared topics and excludes all shared pilot bylines. Candidate topic fanout is 2–75 researchers; output is at most 12 pairs / two per person. Separate actual paper evidence supports each side. Suggestions are hypotheses, never observed edges or a claim of no past collaboration. Topic classification, candidate selection and the selected sampling strategy create bias. [Visual encodings and exact formulas](VISUALIZATION.md) specify all derivations and limitations.

## Neural presentation update

The obsidian connectome changes rendering only: author IDs, sampled works, affiliation categories, pairwise evidence, selection filters and bounds remain unchanged. Curved/tapered branch ports are schematic routing for observed edges; no intermediate identities or inferred edges are generated. Core sizing is bounded by sampled publication and pilot coauthor counts. Gold pins indicate observed VU affiliation, with VUMC/external/unresolved distinctions retained in filters and profiles. Bidirectional pulses are selected-edge interaction effects, never live research signals or causal findings. The standalone source validator passed again after this update.

The application-wide design update derives a shared display palette from stable field IDs without altering classifications. The globe adds local public-domain Natural Earth land outlines as background context only (`public/geo/SOURCE.md`); no institution is geocoded from this basemap. Cross-field-only chord display is the default, with same-field loops available explicitly. Neither mode changes aggregate data or distinct-paper evidence.

## Research intelligence derivations

The subsequent intelligence milestone uses the existing snapshot exclusively. Full-population analysis is independent of the 800-node render cap. Known ORCID-conflict identities remain searchable but are excluded from person shortlists. Suggested pairs require at least two shared source topics and two supporting sampled papers per person, and exclude joint bylines including consortium works. Local connector examples have actual coauthor witnesses; they do not claim global betweenness. Mentor evidence requires direct VU affiliations on the displayed person's publications, with support in the last three sampled years; current role and availability remain unverified.

Primary-topic concentration shares divide by all sampled works. Historical shifts are exploratory 2016–2020 versus 2021–2025 comparisons, each 3,125 works; unsupported or unbalanced history declines comparison. International shares are distinct non-US-country-code work unions with overlapping country counts, including consortium bylines. Every insight carries publication evidence, formulas and limitations. Full methods and measured results: [INTELLIGENCE.md](INTELLIGENCE.md). No statistical significance, university-wide trend, mentorship opportunity or collaboration probability is claimed.


## Reconciled full-corpus application eligibility

The immutable direct-VU source harvest is accounted for in `CORPUS_RECONCILIATION.md`/JSON. Application integration does not collect additional records. It admits 173,175 accepted works and 423,302 stable source researcher IDs; 92 undated records remain separate. As of 2026-12-05, one source/publisher-supported 2027 record is retained and flagged in profiles, excluded from already-dated activity denominators (173,174). Historical affiliations and current appointments remain distinct; no name-based identity merges or current-faculty inference are made.

Application projections stream and hash-check source works, aggregate observed pair/work evidence, precompute transparent intelligence and expose exact paginated evidence. Historical trends compare adjacent complete calendar windows in the harvested source corpus, without sample weighting or a claim of audited university output. Identity-conflicted IDs remain searchable but are excluded from person shortlists. Detailed formulas, freshness, query performance and recovery are documented in `CORPUS_APPLICATION.md`.


## Ongoing freshness

Free updates use an overlapping bounded publication-date query, not OpenAlex's paid creation/update-date filters/sorts. Upsert and deduplication use stable work IDs, never names. Replaced derived postings and recomputed historical affiliation unions live only in a new recovery fork, retaining original sources and before/after hashes. A missing result is not evidence of deletion. Old name/ORCID aliases remain unverified historical evidence unions; person-level correction/removal follows private review.

Late-indexed old works, out-of-window corrections and disappeared/merged records are not comprehensively detected. The latest-publication view excludes future and quarantined records and labels missing source-index/local-observation dates honestly. New records retain source-created/source-updated dates and local observation/checking separately. See [RESEARCH_FRESHNESS.md](RESEARCH_FRESHNESS.md) for dated authoritative-source verification, budgets and operational limitations.
