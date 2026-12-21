# Obsidian research connectome

The homepage and `/network` show a real, bounded coauthorship graph. The terrain/tile/mountain design is retired; its experimental source/data helpers are not active application views. All views use the active immutable 10,000-work pilot, actual dates **2010-01-01–2025-12-31**, with 625 works per year. This is an equal-year seeded sample, not total annual output or Vanderbilt's entire ecosystem. The original 500-work recent snapshot remains an explicit recovery/regression fixture. Manual publication/source review remains pending.

## Neural visual encodings

| Mark | Exact meaning |
| --- | --- |
| Neuron core | One real OpenAlex author ID, with the source name and observed variants. The irregular soma shape is metaphorical styling, not anatomy. |
| Core size | `1.6 + min(3.1, 0.65 ln(1 + sampled publications) + 0.3 ln(1 + pilot pairwise coauthor count))` scene units. Selection temporarily enlarges the core. It does not encode research quality. |
| Color | Indigo/violet/blue/cyan palette by the researcher's most frequent primary-topic scientific field across sampled works; lexical ID tie break. Missing field evidence stays Unclassified. The shared palette is keyed to stable field IDs across all views; filtering/reordering never changes a field color. It changes display colors, not source classification or IDs. |
| Small gold pin | VU affiliation appears in at least one sampled byline. A dual VU/VUMC author is in VU, but profiles retain both institutions. VUMC without VU, external and unresolved categories remain explicit in filters/profiles. No current-employment claim. |
| Branch | Exactly one existing observed pairwise coauthorship edge. Width also scales with capped square-root shared-work weight. Source/target positions are unchanged by curve styling; no intermediate author or inferred relationship is added. |
| Branching ports / curvature | Deterministic schematic routing of incident edges through shared angular ports and cubic curves. Tapered trunks give a dendritic appearance; apparent junctions are not additional identities. |
| Bidirectional light traces | Selected-edge interaction effect only. Not live activity, information flow, citation direction, influence, funding or a research finding. Native signals/pause controls stop them; reduced motion disables them. |
| Depth / proximity / glow | Perspective and force-layout styling. Not measured semantic similarity or empirical closeness. Bloom follows real node/edge lights; no fabricated star-field nodes are present. |
| Cluster annotations | Up to four leading fields, labeled with exact researcher counts in the displayed subset. These are scientific-field labels, not discovered biological or academic communities. |

## Evidence and exploration

Search spans all 79,489 represented researcher IDs, independent of the visible subset. Profiles show source publications, topics, retrieval-time citation counts, affiliation unions, DOI/OpenAlex links and full-pilot pairwise coauthors. Canvas filtering intersects field, affiliation and minimum sampled publication count. A profile's **Show in network / Explore neighborhood** explicitly clears those filters to prioritize the real researcher and observed collaborators.

Defaults: 240 researchers, 120 on small screens; hard caps 800 nodes / 2,400 links. Selection favors VU-connected neighborhoods and is not statistical sampling. 287 consortium works retain bylines but omit pairwise clique expansion. 7,802 unresolved authorships have no fabricated author node. All omissions are disclosed. The UI distinguishes full-pilot and displayed counts.

## Supporting evidence atlas

`/atlas` retains the following views, using the same immutable evidence:

- **Collaborations:** ribbon width counts distinct works containing represented authors in both dominant sampled fields. Cross-field pairs are shown by default; an explicit toggle includes same-field loops, which require at least two represented authors. The center counts distinct source papers for the selection. Outer arcs sum incident pair weights; a work can contribute to multiple pairs, so arc area is not a unique-publication share. Every ribbon has exact source papers.
- **Global footprint:** orthographic Natural Earth land background, graticule and great-circle byline connections at seven sourced representative campus/city coordinates. Non-origin marker radius is `2.5 + 0.5√shared works`; VU uses a fixed origin symbol. VU/VUMC share source city coordinates but remain distinct records/evidence. All other 7,503 institutions remain unmapped. Source URLs, precision, mixed-datum/world-scale limitations and check dates are retained. Country bars independently count distinct papers per source country across 147 countries; counts overlap. No country-centroid guessing, researcher-location claim or formal-agreement claim.
- **Evolution:** stacked exact yearly primary-field sample counts across 16 years. Each year contains 625 sampled works; equal counts are the sampling allocation, not actual university output. Short-span snapshots retain daily aggregation. The slider opens actual papers. Field highlighting dims other stack layers while filtering the date evidence; it does not rescale the all-field axis. Historical/source coverage is incomplete; no institutional annual totals, growth/decline or extrapolation.
- **Discovery:** up to 12 VU cross-field pairs, at most two/person, with at least two shared source topics and no shared work anywhere in the pilot, including consortium bylines. Candidate topic fanout is 2–75 eligible researchers. `weight(t)=1+ln((N+1)/(eligible topic frequency+1))`; score is shared-topic weight / union-topic weight, not a probability. All source topic assignments are used without a new confidence threshold. Separate actual publication evidence supports each side. Broad-topic and sampling biases remain. Suggestions establish neither feasibility nor consent, never enter observed network edges, and never assert absence of prior collaboration outside the pilot.

Work primary fields (date view) and researcher dominant sampled fields (chord/network) answer different questions. Aggregate byline views include represented consortium authors omitted from pairwise expansion.

## Performance and accessibility

The renderer uses an instanced soma mesh, point halos, and two indexed ribbon layers sharing geometry: 21 samples / 42 vertices per edge, maximum 100,800 vertices / 288,000 indices. The existing 150-iteration worker retains progressive batches and bounded repulsion. Pixel ratio is capped at 1.5 (1.25 above 500 nodes); demand-driven active rendering targets 60 fps and stops idle animation callbacks and background GPU frames. Camera movement temporarily bounds offscreen pixels and uses 75% bloom-buffer resolution, restoring full prior quality on settling; no neuron, branch, color or effect is removed. Bloom is bounded to existing Three.js passes. Only user-selected, enabled, unpaused signals animate. Workers, GPU buffers, passes, listeners and observers are disposed on replacement/unmount.

Native filters/lists and search provide keyboard alternatives to picking. `⌘/Ctrl K` or `/` focuses search; Escape closes overlays. Visible focus, text evidence, reduced-motion behavior and WebGL fallback preserve access. Filters and the color legend are collapsed initially. Small-screen profiles and controls remain accessible. This is not a claim of universal device frame-rate performance.

## Validation

Real-snapshot tests cover graph identity/evidence/filtering/caps, aggregation, coordinates, Discovery exclusions/score, payload bounds, curve endpoints, deterministic branch geometry, degeneracy and count-based core sizing. HTTP checks cover the homepage, APIs, 404, `/network` and `/atlas`. Current Playwright checks use the running local app. See `PROGRESS.md` for exact results; previous port-binding failures are historical.

## Shared interaction system

The labelled five-view rail, prominent search and compact header share navigation across all views. Visible Filters/Researchers buttons, active discipline/affiliation chips, larger evidence text and keyboard profile tabs support exploration. All views share self-hosted Geist typography, bespoke neural glyphs, restrained gold coverage accents, stable field colors, focus/hover states and contextual evidence surfaces. On mobile, navigation moves to the bottom and evidence follows each plot.

The search combobox covers the full pilot even when only a subset is rendered. Empty search provides five real view commands; arrows/Enter choose, Escape dismisses, and Cmd/Ctrl-K or slash focuses. Search loading, no matches and request failure are explicit states. No generated recommendations are inserted into name results.

Natural Earth land outlines provide geographic context only. They do not support affiliation, geolocation or collaboration claims; those still require the separately sourced seven institution records. Font and basemap source/license notes are included with the local assets.

The performance milestone changes camera scheduling, wheel interpolation, temporary render resolution and surrounding interface only. All encodings above remain unchanged. Exact before/after measurements and hardware limits are in [PERFORMANCE.md](PERFORMANCE.md).

## Expanded delivery

The neural renderer, palette, organic geometry, controls and adaptive quality policy are unchanged. Above 2,000 publications, cached server indexes select bounded network windows and global search/profile endpoints retain access to offscreen people. No full 79,489-node graph is downloaded for a camera interaction. Profile and analytical evidence lists reveal additional records in batches of 50. Actual 10,000-work measurements and quality gaps are in [DATA_EXPANSION.md](DATA_EXPANSION.md).

## Intelligence evidence integration

The 800-node maximum is a render limit; all 79,489 source identities remain searchable and the full sample feeds analytical calculations. Discovery now uses a local cached intelligence projection with selectable potential matches, similar interests, observed connectors, sample concentrations and mentor leads. Each selection opens existing source papers/profiles and exposes the method. Suggestions never become observed neural edges. Known identity conflicts are excluded from person shortlists.

Evolution adds a collapsible rising-sampled-share inspector with guarded five-year comparisons and actual earlier/later papers. Footprint adds selectable country evidence and a distinct international-work union; country shares overlap and no location is invented. Original plot encodings, colors, navigation, progressive rendering and quality policy are unchanged. New controls reuse existing styles. Full formulas, current outputs and limitations: [INTELLIGENCE.md](INTELLIGENCE.md).


## Full-corpus integration

The same neural geometry, palette, camera policy and 240/120 defaults, 800-node/2,400-link caps now consume database-backed bounded windows. Every accepted researcher ID remains globally searchable; the current scene is a ranked subset, not the indexed population. Absolute source counts/weights remain intact. Dense collaboration hubs can overlap; filtering or a focused neighborhood changes the inspected subset without changing the index.

Coverage distinguishes 173,175 accepted records, 173,174 dated-through-as-of analytical records, one future record and 92 quarantined undated records. No current-faculty count is inferred. Chord widths use complete eligible field-pair witnesses, including consortium bylines; graph pairwise omissions remain separate. Timeline bins reflect harvested source coverage rather than equal-year allocation; current-year coverage is partial. Country counts and concentration shares use eligible works, with exact evidence fetched through paging. See [CORPUS_APPLICATION.md](CORPUS_APPLICATION.md).
