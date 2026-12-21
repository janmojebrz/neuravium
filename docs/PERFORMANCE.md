# UI/UX and camera performance milestone

The neural field palette, organic curves, soma geometry, gold VU marks, signal effect and all source data are preserved. The surrounding workbench now has readable labelled navigation, 15px desktop search, 13–14px controls/evidence, 26px view headings, larger selected-researcher panels and distinct neutral/indigo/violet/cyan surfaces. Filters and the visible-researcher list have explicit buttons. Active discipline and affiliation chips make the current selection clear. Mobile uses labelled bottom navigation.

## Measurements

Actual available hardware: **MacBook Pro Mac17,6, Apple M5 Max, 36 GB**, Chrome 158.0.8127.108, ANGLE Metal on the Apple GPU. No software renderer or CPU throttling. Production builds on both sides. Two rounds per graph size, same scripted mouse path and wheel events, viewport 1440×960 and device scale 2. The benchmark holds the scene viewport at the original 1382×864 CSS pixels so the wider navigation cannot artificially improve the comparison.

| Graph / interaction | Before FPS | After FPS | Before p95 interval | After p95 interval |
| --- | ---: | ---: | ---: | ---: |
| 240 researchers / rotate | 35.6 | 60.1 | 33.5 ms | 17.2 ms |
| 240 researchers / zoom | 35.9 | 60.0 | 33.3 ms | 25.1 ms |
| 800 researchers / rotate | 35.0 | 60.0 | 33.4 ms | 17.2 ms |
| 800 researchers / zoom | 35.2 | 59.8 | 33.6 ms | 25.1 ms |

FPS is the mean of two runs' submitted WebGL-frame rates. p95 reports the worse run. These are instrumented application frame intervals, not a direct measurement of every screen presentation or input-to-photon latency. Occasional 25ms zoom intervals remain; 60 FPS is an observed average on this hardware, not a guarantee on all MacBooks, browsers, display scales or network sizes.

- Median sampled GPU time during rotation: approximately **1.9 → 1.6ms** at 240 nodes, **2.3 → 2.1ms** at 800. CPU render-callback medians stay below 1ms. GPU queries use `EXT_disjoint_timer_query_webgl2`, sampled every fourth submitted frame, checked asynchronously and discarded if disjoint.
- **18 draw calls/frame before and after**, including postprocessing. Existing instancing and indexed ribbon batching were already efficient. No need to remove researchers, edges, glow or bloom.
- No geometry uploads during the measured settled camera interactions. No per-frame geometry/material allocation. Changing offscreen quality reallocates 11 or 13 render-target textures once at a transition; it does not create per-edge objects each frame.
- Idle animation callbacks: approximately **120–121/sec → 0** after settling. The existing layout is a finite 150-iteration worker (50 batches), not a continuous force simulation. It is now explicitly terminated on completion.
- Default graph remains 240 researchers / 524 observed links; expanded view remains 800 / 2,117. No data or graph-selection rules changed.

Raw before/after results: `performance/before.json`, `performance/after.json`. Earlier exploratory measurements were superseded by these final runs.

## Root cause and implementation

The old `time - lastFrame < 1000/40` gate imposed an artificial ceiling and quantized poorly against the high-refresh display. The loop also requested animation frames forever when no drawing was needed. The measured GPU cost had ample headroom, so a new renderer or less research data would not address the main cause.

- Accumulating 60Hz deadlines handle both 60 and 120Hz displays without a catch-up burst after idle. Controls, layout updates, hover, signals and resizing wake a demand-driven loop; it stops when none need another frame, and cancels while the document is hidden.
- Wheel and toolbar zoom interpolate a bounded target distance independently of irregular input delivery. Normal pixel/line/page wheel sensitivity and pinch normalization follow the installed OrbitControls implementation. Reduced motion skips this easing.
- Camera movement caps offscreen scene work at approximately 2.4M pixels (never above native/full ratio), reduces bloom-buffer resolution to 75%, and can step resolution down further under sustained missed deadlines. All marks and bloom passes still render. The original 1.5 DPR cap (1.25 over 500 nodes), full bloom resolution, strength, radius and threshold return after the camera settles. The canvas remains at its full display resolution.
- Selection updates node emphasis/size/color buffers without recalculating unchanged axon paths. Node highlight colors are precomputed and a scratch color avoids allocations during layout convergence. Graph selection and field colors retain their existing memoized boundaries; camera motion never sets React state.
- The node-limit slider applies after a 220ms pause, avoiding GPU scene and worker teardown at every intermediate drag tick. Other filters remain direct. Search scope and the 800-node / 2,400-link hard caps are unchanged.

The primary-source reference was the installed Three.js 0.187 package, especially OrbitControls, EffectComposer, UnrealBloomPass and ShaderMaterial. Context7 was not exposed in this environment. No new dependency or paid service was installed.

## Repeating and validating

Run `npm run validate` and the standalone source validator as documented in PROGRESS.md. Five pure render-policy tests cover 60/120Hz pacing, native/large-screen budgets, full-quality restoration, long idle deadlines and normalized bounded zoom.

`scripts/performance/browser-benchmark.mjs` accepts an existing Playwright `page` plus `{url, nodes, rounds}`. Use the installed Playwright browser tool or an existing Node Playwright runner; no new test dependency is required. In the browser tool's VM, inject the module source as a local function (remove its `export default`) rather than dynamic-importing it. Run 240 and 800 sequentially, never concurrently on the same GPU. Wait for layout/warmup as the helper does, and compare production builds. The helper creates/closes an isolated context, records actual GL submissions, buffer uploads, resource creation, worker messages and GPU timer samples, and uses identical workloads.

Browser validation also checks full-quality restoration, disabled-WebGL evidence access, reduced motion, paused/signals-off canvas stability, debounced limit changes, keyboard search/profile tabs, affiliation distinctions and navigation across all views. Technical attributes `data-render-scale` and `data-bloom-scale` expose quality transitions to these checks without an end-user debug overlay.

## Research dataset expansion

The renderer and UI design above are unchanged. A subsequent real 10,000-work, 79,489-researcher, 533,144-edge snapshot uses server-indexed bounded views; all identities remain searchable globally. Same production hardware/viewport/DPR and two rounds each: 240 displayed nodes rotate **60.1 FPS**, zoom **60.0**; 800 rotate **60.2**, zoom **60.0**. The optimized 500-work baseline above was 60.1/60.0 and 60.0/59.8. Worst expanded p95 intervals: 25.0ms except 240-node zoom 17.2ms. Draw calls remain 18, geometry uploads during camera motion zero, settled idle frames/callbacks zero.

Current default graph is 240 / 1,247 edges; expanded graph is 800 / 2,400 shown of 5,681 observed edges between selected nodes. No additional data reduction or rendering-effect removal was used. Source snapshots remain intact. Normalized active storage is 26.5 MB compressed; default view is 242,606 bytes JSON / 52,278 gzip. Search and profiles do not download the full graph. Cold server load, index/model generation and remaining limits are recorded in [DATA_EXPANSION.md](DATA_EXPANSION.md). Raw measurements: [performance/expansion.json](performance/expansion.json). Frame averages remain hardware-specific; occasional 25ms intervals are disclosed.

## Research Intelligence Engine

No neural renderer, camera policy or source dataset changed. New analyses are cached on the server and fetched lazily only from analytical views. A repeated production camera benchmark on the same M5 Max hardware/viewport/DPR measured 240-node rotate/zoom 60.2/60.2 FPS and 800-node 60.1/60.0, with 18 draw calls, zero settled callbacks and no camera-interaction geometry uploads. Differences from the expansion baseline are run variation. Occasional 25ms intervals remain. Raw data: `performance/intelligence-rendering.json`.

Engine construction after cached source loads: 837ms once per server/snapshot. Twenty warm machine-learning mentor queries: p50 1.46ms / p95 2.44ms. Overview: 522,396 bytes JSON / 135,695 gzip. Raw results: `performance/intelligence-server.json`; repeat with `node scripts/performance/intelligence-benchmark.mjs`. These are local measurements, not remote latency or universal hardware guarantees. Methods/limits: `INTELLIGENCE.md`.


## Full-corpus application integration

The existing renderer, shaders, palette, worker and adaptive policy are unchanged. The full accepted index has 423,302 researcher IDs; display remains bounded. Same M5 Max/Chrome 158 Metal, fixed CSS viewport/DPR, two rounds: 240 rotate/zoom **60.2/60.0 FPS**, 800 **60.2/60.2**. Draw calls 18; geometry uploads during camera motion and settled callbacks zero; worst p95 interval 25.2ms. Full quality still restores after camera motion. The prior unchanged 10,000-work baseline was approximately 59.9/60.0 at 800.

Read-only indexed delivery avoids loading the full population/graph in JavaScript. Actual production HTTP name search p50/p95 1.12/3.74ms, common prefix 24.4/26.3ms, cold initial view 1.27s, next 800 view 667ms; measured production server peak RSS 437MB. The 2.39GB SQLite projection is distinct from RAM use. Exact mentor evidence indexing reduced a broad query from ~11.75s to 179ms. These are local hardware/loopback results, not remote or total-GPU-memory guarantees. Full methods, storage, cold-start/payload limits and reproducible benchmark commands: [CORPUS_APPLICATION.md](CORPUS_APPLICATION.md). Raw results: `performance/corpus-application-{server,http,browser,rendering,activation}.json`.
