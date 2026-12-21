# Research Intelligence Engine

**Full-corpus integration:** version `2.0.0-corpus` uses the reconciled accepted index; current methods/results and eligibility are in [CORPUS_APPLICATION.md](CORPUS_APPLICATION.md). Source-backed historical affiliation does not establish current employment. The sections below document the retained **10,000-work fallback, version 1.0.0**.

The fallback engine reads the immutable 10,000-work snapshot `expansion-20261205T034639386550Z`. No new publications, dependencies, paid AI APIs, UI redesign or neural-renderer changes accompany this milestone. Outputs are deterministic metadata analyses, not generated research findings. Manual publisher/source and person-identity review remains pending.

## Population and access

**79,489 OpenAlex researcher IDs are indexed; 800 is only the visualization cap**, with 240 default / 120 mobile. All identities remain searchable by name/ID/ORCID through `/api/genome/search`, including identity-flagged and offscreen researchers. A fresh real-data check found Xiongwen Chen, A5000001455, outside the full 800-person window and retrieved his profile. Display limits never limit the intelligence input.

VU (I200719446) and VUMC (I901861585) remain distinct. Classified VU-byline identities without reported ORCID conflicts form the person-analysis background: **10,427**. The source quality report flags 1,355 ORCID conflict groups spanning **3,394 IDs across all affiliations**; flagged IDs stay searchable, but person-based shortlists exclude them. This is a known-conflict precaution, not verified disambiguation. Current appointments are never inferred from bylines.

## Where to explore

| Existing view | Added capability | Evidence |
| --- | --- | --- |
| Discovery → Potential cross-field connections | Similar source topics across different dominant fields, without joint sampled work | Shared topic IDs, weighted score, all supporting papers for each person, source profiles |
| Discovery → Similar interests | Same test across both same-field and cross-field people | Separate publication evidence; no shared byline in the full sample |
| Discovery → Observed cross-field connectors | Field-balanced coauthor neighborhoods with explicit brokerage examples | Two real coauthors and their separate shared papers with the connector |
| Discovery → Sampled research concentrations | Primary-field shares and top 30 primary topics | Exact counts, full denominator and supporting papers |
| Discovery → Undergraduate mentor leads | Interest/discipline matching to historically VU-affiliated research leads | Direct-VU byline papers, latest VU evidence date, source topics and profile |
| Evolution → Rising sampled topic shares | Guarded historical primary-topic comparison | Earlier/later counts, denominators, shares, years and publications |
| Global footprint → International collaboration patterns | Non-US country-code unions and selectable country evidence | Distinct works, overlapping shares, all international/country publication lists |

The existing plots, scientific encodings, navigation and researcher profiles remain. Added controls use the established workbench styles; analytical panels open on demand. Evidence lists reveal more records in batches of 50. No insight adds suggested edges to the observed connectome.

## Calculations and limits

### Collaboration and interest matches

Build topic sets for each background identity from all its sampled publications. Candidate seeds are source topics occurring in **2–75** background researchers; broad topics cannot seed candidate enumeration. This bounds computation and creates an explicitly incomplete candidate search. There are 2,302 usable seeds, 180 excluded broad seeds and 506,685 distinct candidate pairs before evidence exclusions.

Require at least **two shared topics**, supported by **at least two distinct works per person**. Reject joint publications anywhere in the sample, including consortium bylines omitted from the pairwise graph. Reject shared ORCIDs and reported identity-conflict IDs. Cross-field mode also requires different dominant sampled fields; similar-interest mode allows either.

`weight(t) = 1 + ln((N + 1)/(researchers with topic t + 1))`

`score = sum(shared-topic weights) / sum(union-topic weights)`

Here N is all classified, identity-unflagged VU background identities, including people who cannot meet the final two-paper threshold. All assigned topics contribute to scoring; no new classification-confidence threshold is invented. Rank by score, shared-topic count, then stable IDs. Return top 20 per mode with at most two occurrences per person. Score is metadata similarity, not a collaboration probability, feasibility assessment or proof of no past collaboration outside this sample. Two supporting papers are a minimum, not strong empirical certainty.

### Cross-field connectors

Use the full observed pairwise graph, not the current 800-node display. Exclude identity-flagged neighbors and neighbors without a classified dominant field. Count each remaining distinct coauthor once in its dominant field. Require at least five classified coauthors across at least three fields.

`balance = 1 − sum((coauthors in field / classified coauthors)²)`

`rank score = balance × ln(1 + classified coauthors)`

Inspect at most the first 200 ranked candidates, returning at most 20. A displayed candidate must have a concrete witness pair: two different-field coauthors linked to that person, but with **no joint sampled byline with each other**. Each side carries real shared-publication IDs. Absence checks include consortium records, so a missing pairwise edge alone is insufficient.

This measures local cross-field brokerage examples, not global betweenness, articulation points, causal influence or proof that whole disciplines are disconnected. Omitted consortium cliques, unknown classifications and identity exclusions affect results. For example, Joshua C. Denny has 324 qualifying coauthors across eight fields, balance 0.792 and score 4.582 in this sample. The UI links both witness coauthors, their separate papers and his full sampled profile; it makes no current-role claim.

### Research concentrations

Count distinct publications by OpenAlex **primary** field/topic. Share is count / all 10,000 works, including unclassified ones; a work has at most one primary assignment. Fields partition the sample; top-30 topic output is a shortlist, not the full topic inventory. Medicine is 3,680 / 10,000 (**36.80%**) and the leading primary topic, Contact Dermatitis and Allergies, is 176 / 10,000 (**1.76%**). Source-paper lists support both counts.

Equal annual sampling gives each year equal influence. These are concentrations in this sample, not proportional institutional output, departmental structure, funding, quality or leadership rankings. Source classifications can be missing or incorrect.

### Historical topic signals

Decline analysis when coverage is not a seeded equal-year sample with ten contiguous complete annual strata, at least 100 works each, matching the declared quotas. The original 33-day pilot explicitly receives no historical signal. For the expansion, compare **2016–2020** with **2021–2025**, each **3,125** sampled works.

Count primary-topic works / all sampled works in each window. An exploratory rising-share candidate requires at least ten later works, at least **0.5 percentage-point** gain, at least **2×** earlier share (or zero earlier), and presence in at least three later years. Rank by percentage-point gain, later count and topic ID. Return at most 20; **one** currently meets the rule.

Pulsars and Gravitational Waves Research: **3/3,125 (0.096%) → 26/3,125 (0.832%)**, +0.736 percentage points, 8.67× sampled share, represented in all five later years. Every earlier/later source paper is accessible. This is a selected descriptive shift, not statistically established emergence or Vanderbilt output growth. There is no significance test, multiple-comparison correction, causal inference or forecast. Sampling variation, retrospective classification and source coverage can explain changes.

### International collaboration patterns

The operational definition is at least one represented byline institution with a resolved country/territory code other than `US`. Count each work once in the union: **3,299/10,000 (32.99%)**. Each country's count is its own distinct-work set / all sampled works; a work can belong to multiple countries, so shares do not sum to 100%. Germany has 871 supporting works; United Kingdom 787. These describe sampled bylines, including consortium records, not nationality, formal agreements, travel or sovereign-status judgments.

Missing country codes remain unresolved; no new coordinates are invented. Only the existing seven curated locations appear on the globe; country evidence is available for unmapped institutions too. All country-paper lists and the international union are inspectable. Equal-year sampling and consortium composition affect country comparisons.

### Undergraduate mentor leads

Require an identity-unflagged VU-byline researcher with a classified dominant field and **at least two directly VU-affiliated sampled papers**, including at least one in **2023–2025**, the last three sampled years. A union-of-affiliations label alone is insufficient. Current data supports **1,367 potential research leads** before interest/field filters.

All query keywords must appear within one source topic name (case/accent normalized); evidence is restricted to that person's **direct-VU** papers containing a matching topic. Discipline filter uses dominant sampled field. Rank by matching paper count, latest direct-VU date and ID; return top 20. Default order is sampled publication support, not mentoring quality. Query results are debounced; stale requests/results are suppressed. Zero matches are shown honestly.

The UI lists matching topics, supporting papers and the latest VU byline date, then opens the existing profile. It does **not** verify faculty status, present employment, undergraduate supervision, availability or willingness. Students should read the work, verify an official lab/department page and ask about undergraduate opportunities. Historical interests may have changed; matching evidence can predate the recent VU byline.

## Architecture and reproducibility

`src/lib/intelligence/{types,model,data}.ts` defines typed, deterministic local derivations. The loader verifies the quality-file hash and uses existing validated genome/atlas sources. Observatory preparation now caches a small direct-VU author→publication index while source bylines are already parsed; it does not retain an additional complete raw source copy. Raw/normalized snapshots and pipeline files are unchanged.

`GET /api/intelligence` returns the bounded overview, snapshot/version, scope, methods and source-paper IDs. `?mode=mentors&q=<keywords>&field=<field ID>` queries the full mentor pool. Invalid mode/field/overlong query returns 400. Responses contain public metadata only and no raw caches/credentials. Results are cached server-side per immutable snapshot; the client fetches them lazily only in analytical views, shares the request and checks snapshot consistency. No engine work, payload or inference runs in the camera render loop.

Legacy `atlas.discovery` remains for compatibility and prior real-pilot regressions. The Discovery interface now uses `/api/intelligence`, with stricter identity/evidence gates and explicit methods; legacy top-12 suggestions are not the new engine's output.

## Validation and performance

**79 tests pass: 35 Python + 44 Node**, with no skips, plus ESLint, strict TypeScript and production build. Seven full real-data engine tests independently verify scoring, identity exclusions, all joint-byline absence checks, connector witnesses/field distributions, exact concentration/evidence counts, historical refusal for unsupported/broken coverage, country unions and direct-VU mentor bylines/keyword matches. HTTP tests exercise the endpoint and invalid inputs. Source-pilot and renderer-policy regressions remain intact.

Fresh production browser checks cover all five Discovery modes, source profiles, interest search/empty results/discipline filter, historical evidence/field highlighting, country selection, and offscreen Xiongwen Chen search. Desktop screenshots were inspected. Every Discovery mode and opened analytical panel fits at 390px without horizontal overflow. Normal contexts show no page/console errors and no external requests; all analysis is local. Separate intentionally intercepted 503 failures confirmed both analysis and mentor-search retry recovery. New method text was checked at 13px (analytical notes 12px); source-paper order preserves the backend evidence/recency order.

| Measurement | Actual result |
| --- | ---: |
| Cached-source engine construction | 837 ms once/server snapshot |
| Warm mentor query, 20 runs p50 / p95 | 1.46 / 2.44 ms |
| Overview JSON / gzip | 522,396 / 135,695 bytes |
| 240-node rotation / zoom | 60.2 / 60.2 FPS |
| 800-node rotation / zoom | 60.1 / 60.0 FPS |
| Draw calls/frame / settled idle callbacks | 18 / 0 |

Node 24.21.0 local benchmarks separately measured genome load 1,301ms and atlas load 1,063ms before engine construction; these are not network or browser-startup latency. Mentor timing uses `machine learning`; different keywords/data/hardware vary. Raw server results: [performance/intelligence-server.json](performance/intelligence-server.json); repeat with `node scripts/performance/intelligence-benchmark.mjs`.

Camera measurements use the same M5 Max MacBook Pro (36 GB), Chrome 158 / ANGLE Metal, production build, fixed 1382×864 scene, 1440×960 viewport/DPR2 and two rounds per size as the expansion baseline. That baseline was 60.1/60.0 at 240 and 60.2/60.0 at 800. These small differences are run variation, not claimed speedups. Worst current p95 intervals are 25.2ms at 240, 17.1ms rotation / 25.1ms zoom at 800; geometry uploads during camera interaction remain zero. These are submitted-frame averages, not universal FPS or input-to-photon guarantees. Raw results: [performance/intelligence-rendering.json](performance/intelligence-rendering.json).

Protected renderer/worker/geometry/camera-policy/design files, dependencies, dataset pointer and source manifests were hash-checked unchanged. Final standalone source validation and `git diff --check` pass. No collection, paid service, commit, push or deployment.

Next: manually review source/identity examples and assess usefulness with researchers and undergraduate users. No claimed finding or mentor opportunity should be treated as independently verified until reviewed.
