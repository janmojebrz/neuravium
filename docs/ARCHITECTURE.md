# Architecture

## Application and modules

Next.js App Router, strict TypeScript, Tailwind/CSS, npm, Three.js and three small D3 modules (contour, chord, geo). Self-hosted Geist typography avoids remote font requests. Local read-only SQLite serves the full corpus; no hosted visualization service.

- `/` and `/network`: server `loadGenome()` supplies coverage; `components/genome/explorer.tsx` loads the compact real graph, owns search/filter/profile state and applies a presentation-only neural palette. `?researcher=<short OpenAlex author ID>` focuses an existing researcher.
- `components/genome/network.tsx`: client-only Three.js renderer, instanced irregular soma cores, point halos/VU pins, indexed tapered ribbons, OrbitControls and bloom/output passes. `connectome.css` provides neural-view base styles; `components/interface/product.css` owns the shared product identity and responsive layouts. No graph framework or new dependency.
- `lib/genome/connectome.ts`: pure deterministic branch sampling, count-based core sizing, color and identity-seed functions. Each curve retains its observed source/target endpoints; angular branch ports are layout aids only. `graph.ts`, `transport.ts` and the 150-iteration force worker retain existing graph logic.
- `/atlas`: cached `loadAtlas()` → supporting chord, geographic, date and Discovery views. Terrain is not imported or exposed by this application route. `lib/observatory/{model,data,types}.ts` retains tested aggregate contracts; `/api/observatory` serves the static public projection. SVG titles are single strings; chord SVG paths round subpixel coordinates to six decimals to prevent Node/browser trigonometric serialization differences during hydration.
- `/api/genome` is the compact public endpoint; large datasets use separate bounded view/search/profile endpoints. No visualization calls upstream APIs or handles credentials.

## Immutable data boundary

`lib/genome/data.ts` resolves the validated `data/active.json` snapshot (or an explicit safe `VANDYGENOME_SNAPSHOT` override), verifies consumed source SHA-256 hashes, decompresses gzip tables and caches its public projection. The original pilot remains an explicit regression fixture. The observatory verifies additional normalized works/topics/institutions before aggregating. No raw caches, request parameters, arbitrary paths or secrets are sent to clients. `/api/genome` uses short IDs and tuple edges without dropping evidence. The original normalized files/schema are unchanged.

`data/reference/institution_locations.json` is a separate versioned coordinate reference with identity, country, precision, source URL and check date. Matching institution identity and finite coordinate ranges are validated; missing coordinates stay unmapped. It adds no research publications.

See `VISUALIZATION.md` for exact count, layout, discovery, affiliation and omission semantics. Aggregate byline views include consortium evidence; pairwise network omissions remain explicit.

## Scaling and rendering boundaries

Aggregate processing occurs once per build/server cache, not on every client interaction. The original 500-work overview is capped by test at 600 KB; the 10,000-work overview is approximately 4.63 MB JSON / 1.32 MB gzip; only up to 30 VU people per field and 12 discovery pairs are projected. Discovery uses an inverted topic index with bounded topic fanout instead of enumerating all researcher pairs. At substantially larger scope, partition/precompute the same typed projections and paginate evidence rather than loading entire raw snapshots in a browser. The current pilot payload limits do not claim million-record performance.

The neural renderer uses one instanced soma mesh, one point halo buffer and two ribbon layers sharing a single indexed geometry. Twenty segments per observed edge give at most 100,800 ribbon vertices / 288,000 indices at the 2,400-link cap. Pixel ratio is capped at 1.5, reduced to 1.25 above 500 nodes. Active rendering targets 60 fps using accumulated deadlines; a demand-driven scheduler stops idle animation callbacks as well as GPU work and cancels while the document is hidden. Only selected coauthorships animate, and only when signals are enabled, motion is not paused, and reduced motion is off. Curves rebuild only while layout positions move. Selection updates node/highlight attributes without resampling paths. Worker, controls, observers, labels, postprocessing targets and GPU resources are cleaned up.

D3 evidence views remain lazy-loaded SVG/native controls. Reduced motion skips camera easing and progressive position batches; WebGL failure preserves search/profiles/lists. The interface has no fabricated ambient particle network. Typography uses a locally served, unmodified Geist Latin variable font with its SIL OFL license and provenance.

## Processing and checks

Standard-library Python `scripts/data/vandy_pipeline` owns cached HTTPS ingestion, normalization, atomic immutable snapshots and validation. Optional `OPENALEX_API_KEY` stays in Python environment only, never `NEXT_PUBLIC_*`. The subsequent authorized expansion adds year-stratified collection without changing the source schema or renderer.

Node 24/npm 11, lockfile, ESLint, strict TypeScript and `npm run validate` cover Python tests, lint/types/build, graph/connectome/observatory tests and production HTTP smoke tests. Native Node TypeScript imports require `allowImportingTsExtensions` with `noEmit`; no new test transpiler. Build/dev use Webpack. Restricted environments may block ports; browser interception of actual built files is an explicitly separate check.

No paid APIs, deployment, commits or pushes. Major future architecture changes require approval.

## Shared interface

`components/interface/chrome.tsx` owns the custom neural wordmark, compact header, coverage control and five-view navigation rail (bottom navigation on small screens). `research-search.tsx` supplies one full-pilot combobox/listbox experience: name matches, affiliation labels, empty-query view commands, arrow/Enter navigation, Escape, outside dismissal and Cmd/Ctrl-K or slash. Small-snapshot aggregate views load the index on demand; large snapshots query global server search and individual profiles.

The existing `/atlas#atlas|footprint|evolution|discovery` view contract is preserved. Same-path links/commands use native hash navigation so the subscribed state, history and browser Back remain synchronized. Shared `fieldColor(id)` derives display colors from stable scientific-field IDs, independent of list ordering or filters. Source classifications are never rewritten.

Analytical views use compact headings, native controls and source inspectors. The chord defaults to cross-field pairs with optional within-field loops; its central count is distinct source works for the current selection. Timeline field highlighting preserves the total stack and filters date evidence. Discovery retains its separate observed-paper evidence and transparent scoring method.

`public/geo/world-land.geojson` is a local Natural Earth 1:110m land background, with source/hash/public-domain terms in `public/geo/SOURCE.md`. It changes no institution coordinates, country aggregation or research metadata. Fetch failure leaves the globe, sourced markers and evidence usable. Both basemap and font are served locally; no runtime third-party resource is needed.

## Camera interaction policy

`lib/genome/render-policy.ts` owns tested 60/120Hz deadlines, bounded wheel normalization and adaptive pixel budgets. `network.tsx` wakes on controls, hover, worker progress, selection, resize and visibility changes. Static frames keep the prior 1.5/1.25 DPR and full-resolution bloom. While the camera moves, offscreen scene work is bounded to approximately 2.4M pixels and bloom buffers use 75% resolution; sustained missed deadlines can reduce the offscreen ratio further. Full quality returns after motion settles. Every author, edge, segment, color and glow material remains present.

Wheel/toolbar zoom eases a clamped distance target; reduced motion applies it immediately. The worker is explicitly terminated at its final batch. A selection made during layout completion is re-anchored to the final real node unless the user takes over the camera. Node colors are precomputed and geometry/materials are reused. The node-limit slider debounces scene replacement by 220ms. `PERFORMANCE.md` records actual measurements, instrumentation limits, unchanged draw counts and raw artifacts.

## Expanded snapshot delivery

`data/active.json` selects the validated immutable snapshot; `VANDYGENOME_SNAPSHOT` can explicitly select a safe snapshot basename for recovery/testing. The original pilot remains pinned in legacy regression tests. The loader caches projections by snapshot and verifies source hashes. Production must be rebuilt after activation.

For datasets above 2,000 publications, Explorer fetches bounded `/api/genome/view` projections; cached full-server adjacency/ranking indexes avoid scanning every edge per filter. Full name/ID/ORCID search uses cached normalized aliases at `/api/genome/search`; profile evidence loads at `/api/genome/profile/:id`. These are local file-backed endpoints, never upstream API proxies. Search scope is independent of render limits. Views send actual selected researchers/edges plus global counts; no publications are claimed absent merely because their records are not in the window. The renderer, UI design, 240/120 defaults, 800/2,400 caps, progressive worker and camera quality policy remain unchanged.

The public `/api/genome` endpoint is explicitly windowed on larger datasets instead of exporting the entire graph into a browser. Profile projections include all sampled works and incident pairwise coauthors for that identity. Each dataset retains all normalized evidence server-side. Annual timeline aggregation is used beyond a two-year span, with explicit sample-allocation caveats; day bins remain for the original pilot. Source lists reveal evidence in batches of 50 instead of creating thousands of DOM rows at once.

The Python expansion collector uses the existing normalization/validation schema plus a separate resumable SQLite acceptance ledger and compact JSON snapshots with lossless gzip for tables above 2 MB. Hashes cover stored bytes; the normalized semantic contract is unchanged. This is not an application database migration. Four anonymous singleton prefetch threads share a serial rate/budget reservation lock; page acceptance is transactional and a run lock prevents duplicate collectors. Cached requests and prior snapshots are not deleted.

## Research Intelligence Engine

`lib/intelligence/{types,model,data}.ts` derives deterministic metadata insights from the same validated genome/atlas. `/api/intelligence` returns a bounded overview; `?mode=mentors&q=&field=` queries all eligible direct-VU research leads. The data loader checks the quality-table hash and caches per immutable snapshot. Observatory preparation caches a small direct-VU author→work index while bylines are already parsed, supporting mentor evidence without a third retained raw-source copy.

Discovery adds modes using existing plot/evidence styles. Evolution and Footprint have collapsible analytical evidence. `use-intelligence.ts` shares a lazy local request, handles errors/retry and checks snapshot identity. Mentor searches debounce and abort stale requests. The homepage does not import or execute the engine; no camera-loop, neural geometry, shared design, dependency or dataset changes. Legacy atlas suggestions remain compatible; the interface uses the stricter new endpoint. Exact definitions/limits: `INTELLIGENCE.md`.

## Full-corpus collection boundary

`vandy_pipeline/corpus.py` adds a separate ignored SQLite acquisition/search index with transactional cursor checkpoints, FTS5 names, publication-level affiliation postings, topic/edge evidence and persistent free-allowance reservations. It validates one work at a time instead of materializing the corpus in Python RAM. The source acquisition database stays immutable. A separate application projection now provides database-backed `GenomeData`/atlas/intelligence through the existing contracts; legacy JSON remains the recovery provider. See `FULL_CORPUS.md`.


## Full-corpus application provider

`build_application.py` streams verified accepted source bodies into a new immutable `corpus-*` projection. `application_intelligence.py` computes bounded scientific summaries offline. FTS5 aliases/ORCIDs, direct bylines, aggregated pair/work evidence and mentor-topic postings are indexed on disk. The source ledger, reconciliation overlay and all fallback snapshots remain unchanged.

`lib/genome/active.ts` resolves the safe active basename. `lib/genome/corpus.ts` checks the projection checksum and source fingerprint, then opens built-in Node 24 SQLite read-only with a 32 MB page cache. It loads summaries and bounded query results, not all identities/edges into JavaScript. Eight bounded view results are retained; SQL search covers every admitted identity. The neural renderer/worker/design tokens and rendering caps are unchanged.

`POST /api/evidence` provides count plus dated, paginated source records for field/topic/year/country/institution/chord selections or explicit evidence IDs. Summaries omit corpus-sized paper/evidence arrays; views fetch the exact records on demand, initially 2–6, then 50. Analytical selectors exclude future and quarantine; explicit source evidence may include visibly flagged future metadata. See [CORPUS_APPLICATION.md](CORPUS_APPLICATION.md) for version, eligibility, activation, measurements and recovery.


## Accuracy and compliance boundary

The existing data/design/renderer contracts remain. `genome/identity.ts` whitelists public researcher fields and distinguishes reported conflicts from unverified source identities. A 4 MB read-only source SQLite connection supplies bounded work-type lookups to profiles/paged evidence without changing the immutable application index. This identifies source-classified retraction notices, not every retracted article. Historical-role, same-name ambiguity and mentor limitations remain visible; suggestions never become observed graph edges.

`/about` carries the local rights/privacy/corrections and credits notice; available package/vendor notices are served separately. Geography metadata includes source-specific attribution. Global no-referrer and non-indexing headers/robots do not provide authentication; npm commands remain loopback-bound. Private case records belong in Git-excluded `data/private/`. Public-release decisions remain in `LEGAL_AND_COMPLIANCE.md`.


## Freshness and recent publication discovery

The existing SQLite/Next.js architecture remains. `vandy_pipeline/updates.py` stores resumable bounded-window deltas and materializes a new source recovery fork, using a work-ID edge index for efficient posting replacement and recomputing affected affiliation unions. The generic offline projection builder derives counts from its actual source and recomputes global scientific summaries. `update_validation.py` gates projection/index/source consistency; promotion is a separate opt-in command with pointer audit and baseline check. Original source/application snapshots remain immutable.

`latest_index.py` builds a separately hash-bound FTS5 index under ignored `data/indexes/<snapshot>`. `/latest` and `/api/latest` read paginated publication/title/name/topic results; per-publication affiliation indicators use retained source authorships rather than global historical role unions. `/api/freshness` exposes whitelisted active/attempt metadata. Only a bounded result page reaches the browser. Freshness details load on coverage-panel demand, with no timer or camera-loop work.

Data-dependent pages and unversioned graph/atlas endpoints are dynamic/no-store to prevent build-time snapshot payloads surviving a data-only promotion. Heavy preparation remains cached per immutable snapshot/process. A process restart and browser refresh after promotion selects one consistent snapshot without rebuilding visualization assets. The neural renderer/worker/materials and caps are unchanged. Weekly remote supervisor templates are inert `.example` files; installing/enabling them or automatic promotion is not authorized. Full permission/limitations/operations: [RESEARCH_FRESHNESS.md](RESEARCH_FRESHNESS.md).
