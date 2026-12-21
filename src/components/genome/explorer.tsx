"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Filters, GenomeData, Graph } from "@/lib/genome/types";
import { unpackGenome, type GenomeTransport } from "@/lib/genome/transport";
import { DEFAULT_LIMIT, selectGraph } from "@/lib/genome/graph";
import { Icon } from "./icons";
import { affiliationLabel, Profile } from "./profile";
import { fieldColor } from "@/lib/genome/connectome";
import "./connectome.css";
import "./presentation.css";
import { REMOTE_THRESHOLD, type ViewTransport } from "@/lib/genome/projections";
import { ProductHeader } from "@/components/interface/chrome";
import { FreshnessNote } from "@/components/interface/freshness-note";
import { ResearchSearch } from "@/components/interface/research-search";

const Network = dynamic(() => import("./network"), { ssr: false, loading: () => <div className="loading-orbit"><span/>Preparing the 3D canvas</div> });
const fmt = (n: number) => n.toLocaleString("en-US");
const date = (s: string) => new Date(s + (s.length === 10 ? "T12:00:00Z" : "")).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function Explorer({ coverage }: { coverage: GenomeData["coverage"] }) {
  const [data, setData] = useState<GenomeData | null>(null);
  const remote = coverage.publications > REMOTE_THRESHOLD;
  const [serverGraph, setServerGraph] = useState<Graph | null>(null);
  const [detail, setDetail] = useState<{ id: string; data: GenomeData } | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [filters, setFilters] = useState<Filters>({ group: "all", affiliation: "all", minWorks: 1, limit: DEFAULT_LIMIT, focus: null });
  const [limitDraft, setLimitDraft] = useState(DEFAULT_LIMIT);
  const [selected, setSelected] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [signals, setSignals] = useState(true);
  const [legendOpen, setLegendOpen] = useState(false);
  const [presentation, setPresentation] = useState(false);
  const presentationButton = useRef<HTMLButtonElement>(null);
  const wasPresenting = useRef(false);
  const [progress, setProgress] = useState(0);
  const [reset, setReset] = useState(0);
  const [zoom, setZoom] = useState(0);
  useEffect(() => {
    if (presentation) document.getElementById('exit-presentation')?.focus({ preventScroll: true });
    else if (wasPresenting.current) presentationButton.current?.focus({ preventScroll: true });
    wasPresenting.current = presentation;
  }, [presentation]);
  useEffect(() => {
    if (remote) {
      const timer = window.setTimeout(() => {
        const id = new URLSearchParams(window.location.search).get("researcher");
        if (id) { setSelected(id); setFilters(f => ({ ...f, focus: id })); }
        if (window.matchMedia("(max-width: 700px)").matches) { setFilters(f => ({ ...f, limit: 120 })); setLimitDraft(120); }
      }, 0);
      return () => clearTimeout(timer);
    }
    const abort = new AbortController();
    fetch("/api/genome", { signal: abort.signal }).then(async res => {
      if (!res.ok) throw new Error("The research snapshot could not be loaded.");
      const value = unpackGenome(await res.json() as GenomeTransport);
      if (!value.researchers || !value.coverage) throw new Error("The research snapshot is incomplete.");
      setData(value); setError("");
      const requested = new URLSearchParams(window.location.search).get("researcher");
      if (requested && value.researchers.some(r => r.id === requested)) { setSelected(requested); setFilters(f => ({ ...f, focus: requested })); }
      if (window.matchMedia("(max-width: 700px)").matches) {
        setFilters(f => ({ ...f, limit: 120 })); setLimitDraft(120); setPanelOpen(false);
      }
    }).catch(e => { if (e.name !== "AbortError") setError("The research snapshot could not be loaded. Try again."); });
    return () => abort.abort();
  }, [retry, remote]);
  useEffect(() => {
    if (limitDraft === filters.limit) return;
    // Dragging the limit should not destroy/rebuild a GPU scene for every tick.
    const timer = window.setTimeout(() => { setFilters(f => ({ ...f, limit: limitDraft })); setProgress(0); }, 220);
    return () => window.clearTimeout(timer);
  }, [limitDraft, filters.limit]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.matches('input,textarea,select') || e.target.isContentEditable);
      if (presentation && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); setPresentation(false);
        requestAnimationFrame(() => document.getElementById('researcher-search')?.focus());
        return;
      }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && e.key.toLowerCase() === 'p') {
        e.preventDefault(); setPresentation(v => !v);
      }
      if (e.key === "Escape") {
        if (presentation) { setPresentation(false); return; }
        setPanelOpen(false); setCoverageOpen(false); setLegendOpen(false); setSelected(null);
      }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [presentation]);
  useEffect(() => {
    if (!remote) return;
    const abort = new AbortController();
    const q = new URLSearchParams({ group: filters.group, affiliation: filters.affiliation, minWorks: String(filters.minWorks), limit: String(filters.limit) });
    if (filters.focus) q.set("focus", filters.focus);
    fetch(`/api/genome/view?${q}`, { signal: abort.signal }).then(async r => {
      if (!r.ok) throw new Error("View unavailable");
      const value: ViewTransport = await r.json(), window = unpackGenome(value.data);
      setData(window); setServerGraph({ nodes: window.researchers, links: window.links, eligible: value.eligible, totalLinks: value.totalLinks }); setError("");
    }).catch(e => { if (e.name !== "AbortError") setError("The research view could not be loaded. Retry or change filters."); });
    return () => abort.abort();
  }, [remote, filters, retry]);
  useEffect(() => {
    if (!remote || !selected) return;
    const abort = new AbortController();
    fetch(`/api/genome/profile/${encodeURIComponent(selected)}`, { signal: abort.signal }).then(async r => {
      if (!r.ok) throw new Error("Profile unavailable");
      const value = unpackGenome(await r.json() as GenomeTransport);
      setDetail({ id: selected, data: { ...value, groups: value.groups.map(g => ({ ...g, color: fieldColor(g.id) })) } });
    }).catch(e => { if (e.name !== "AbortError") setError("Researcher evidence could not be loaded. Select the researcher again to retry."); });
    return () => abort.abort();
  }, [remote, selected]);
  const displayData = useMemo(() => data ? { ...data, groups: data.groups.map(g => ({ ...g, color: fieldColor(g.id) })) } : null, [data]);
  const graph = useMemo(() => remote ? serverGraph : data ? selectGraph(data, filters) : null, [data, filters, remote, serverGraph]);
  const profileData = remote ? detail?.id === selected ? detail.data : null : displayData;
  const researcher = profileData?.researchers.find(r => r.id === selected);
  const visibleGroups = useMemo(() => {
    const counts = new Map<string, number>();
    graph?.nodes.forEach(n => counts.set(n.group, (counts.get(n.group) ?? 0) + 1));
    return displayData?.groups.filter(g => counts.has(g.id)).map(g => ({ ...g, visible: counts.get(g.id)! })).sort((a, b) => b.visible - a.visible) ?? [];
  }, [graph, displayData]);
  const update = (change: Partial<Filters>) => { setFilters(f => ({ ...f, ...change })); setProgress(0); };
  const choose = (id: string) => { setSelected(id); setListOpen(false); };
  const neighborhood = () => { update({ group: "all", affiliation: "all", minWorks: 1, focus: selected }); setReset(r => r + 1); };
  const clear = () => { setFilters(f => ({ group: "all", affiliation: "all", minWorks: 1, limit: f.limit, focus: null })); setProgress(0); setSelected(null); };
  const discipline = displayData?.groups.find(g => g.id === filters.group);
  const filterCount = Number(filters.group !== "all") + Number(filters.affiliation !== "all") + Number(filters.minWorks > 1);
  return <main className={`genome-app connectome vandy-ui ${selected ? "has-selection" : ""} ${presentation ? 'is-presenting' : ''}`} data-interface="workbench">
    <a className="skip-link" href="#researcher-search">Skip to researcher search</a>
    <div className="synaptic-atmosphere" aria-hidden="true"/>
    {displayData && graph && graph.nodes.length > 0 && <Network graph={graph} groups={displayData.groups} selected={selected} onSelect={choose}
      paused={paused} signals={signals} reset={reset} zoom={zoom} onProgress={setProgress}/>}
    {!data && !error && <div className="loading-orbit" role="status"><span/>Loading the validated research snapshot</div>}
    {error && <div className="stage-message" role="alert"><h2>Connection interrupted</h2><p>{error}</p><button className="primary-button" onClick={() => setRetry(r => r + 1)}>Retry loading</button></div>}
    {graph?.nodes.length === 0 && <div className="stage-message"><h2>No researchers match</h2><p>Broaden the discipline or affiliation filters.</p><button className="primary-button" onClick={clear}>Reset filters</button></div>}
    <ProductHeader corpus={!!coverage.corpus} active="connectome" publications={coverage.publications} coverageOpen={coverageOpen} onCoverage={() => setCoverageOpen(v => !v)}/>
    <section className="scene-title" aria-label="Network introduction"><h1>Research connectome</h1><p>Find a researcher. Follow the connections.</p></section>
    <div className="workspace-tools" aria-label="Researcher exploration">
      <button className="tool-control" aria-label="Toggle exploration filters" aria-expanded={panelOpen && !listOpen} aria-controls="filter-panel" onClick={() => { setPanelOpen(v => !v || listOpen); setListOpen(false); setLegendOpen(false); }} title="Filter by scientific discipline, byline affiliation and publication count"><Icon name="sliders" size={17}/>Filters{filterCount > 0 && <span className="filter-count">{filterCount}</span>}</button>
      <button className="tool-control" aria-expanded={panelOpen && listOpen} onClick={() => { setPanelOpen(v => !v || !listOpen); setListOpen(true); setLegendOpen(false); }} title="Browse the real researchers in the current network"><Icon name="list" size={17}/>Researchers</button>
      <button ref={presentationButton} className="tool-control presentation-toggle" aria-label="Enter presentation mode" aria-keyshortcuts="P" onClick={() => setPresentation(true)} title="Maximize the connectome and hide navigation (P)"><Icon name="present" size={17}/>Present <kbd>P</kbd></button>
      {discipline && <button className="active-discipline" aria-label="Clear discipline filter" onClick={() => update({ group: "all" })}><i style={{ background: discipline.color }}/><span>{discipline.name}</span><Icon name="close" size={13}/></button>}
      {filters.affiliation !== "all" && <span className={`active-affiliation ${filters.affiliation}`}>{affiliationLabel[filters.affiliation]}</span>}
    </div>
    <div className={`explore-dock ${panelOpen ? "expanded" : "collapsed"}`}>
      <ResearchSearch remote={remote} data={displayData} onSelect={choose} onActivate={() => { setPanelOpen(false); setLegendOpen(false); }}/>
      {panelOpen && <div className="filter-panel panel" id="filter-panel">
        <div className="panel-heading"><span>{listOpen ? "Researchers in this view" : "Filter the network"}</span><button className="icon-button" aria-label="Close exploration panel" onClick={() => setPanelOpen(false)}><Icon name="close" size={17}/></button></div>
        {listOpen ? <><p className="view-note">{graph?.nodes.length} researchers shown. Search by name or source ID to explore all {fmt(coverage.researchers)} indexed researcher IDs, including those outside this view.</p><div className="visible-researchers" aria-label="Visible researchers">{graph?.nodes.map(r => <button key={r.id} className="researcher-result" onClick={() => { choose(r.id); setPanelOpen(false); }}><span><strong>{r.name}</strong><small>{affiliationLabel[r.affiliation]}</small></span></button>)}</div></> : <>
        <label className="control-label" htmlFor="discipline">Scientific discipline</label>
        <select id="discipline" value={filters.group} onChange={e => update({ group: e.target.value, focus: null })}>
          <option value="all">All disciplines</option>{data?.groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <label className="control-label" htmlFor="affiliation">Publication affiliation</label>
        <select id="affiliation" value={filters.affiliation} onChange={e => update({ affiliation: e.target.value as Filters["affiliation"], focus: null })}>
          <option value="all">VU + collaborators</option><option value="vu">VU byline observed</option><option value="vumc">VUMC without observed VU</option><option value="external">Other external institutions</option><option value="unknown">Unresolved affiliation</option>
        </select>
        <div className="filter-rule"/>
        <div className="range-label"><label htmlFor="node-limit">Researchers in view</label><strong>{limitDraft}</strong></div>
        <input type="range" id="node-limit" min="80" max="800" step="40" value={limitDraft} onChange={e => setLimitDraft(Number(e.target.value))}/>
        <div className="range-ends"><span>Focused</span><span>Expanded</span></div>
        <details className="filter-advanced"><summary>Publication count</summary><label className="control-label" htmlFor="works-count">Minimum indexed publications</label>
        <select id="works-count" value={filters.minWorks} onChange={e => update({ minWorks: Number(e.target.value), focus: null })}>
          <option value="1">Any publication count</option><option value="2">2 or more publications</option><option value="5">5 or more publications</option><option value="10">10 or more publications</option>
        </select>
        </details>
        {filters.focus && <p className="neighborhood-note">Prioritizing a selected researcher’s observed coauthors. <button className="text-button" onClick={() => update({ focus: null })}>Clear focus</button></p>}
        <p className="view-note">A curated window into the pilot. VU-connected neighborhoods appear first; lower-ranked researchers remain searchable.</p>
        <button className="reset-filters" onClick={clear}><Icon name="close" size={14}/>Reset filters</button>
        </>}
      </div>}
    </div>
    <div className="stage-status" aria-live="polite"><span className={`status-dot ${progress >= 1 ? "settled" : ""}`}/><span>{!data ? "Reading snapshot" : progress < 1 && graph?.nodes.length ? "Resolving connections" : "Research network"}</span><span className="status-divider"/><span>{graph ? `${fmt(graph.nodes.length)} researchers · ${fmt(graph.links.length)} links shown` : `${fmt(coverage.researchers)} researchers indexed`}</span></div>
    {graph && graph.links.length === 0 && graph.nodes.length > 0 && <div className="isolates-note">No pairwise links in this view. Try broader filters; consortium bylines are available in profiles.</div>}
    {researcher && profileData && <Profile key={researcher.id} researcher={researcher} data={profileData} onClose={() => setSelected(null)} onSelect={choose} onNeighborhood={neighborhood} visible={!!graph?.nodes.some(n => n.id === researcher.id)}/>}
    {remote && selected && !researcher && !error && <div className="profile-loading" role="status">Loading researcher evidence…</div>}
    {!researcher && data && legendOpen && <aside className="discipline-key panel" aria-label="Network legend">
      <div className="panel-heading"><span>Color & affiliation</span><button className="icon-button" aria-label="Close network legend" onClick={() => setLegendOpen(false)}><Icon name="close" size={15}/></button></div><p className="legend-hint">Color identifies scientific field. A small gold pin marks VU byline evidence.</p>
      <div className="affiliation-key"><span><i className="vu-marker"/>Vanderbilt University byline</span><span><i className="external-marker"/>VUMC / external / unresolved: see profiles</span></div>
      <details open><summary>Disciplines in this view <span>{visibleGroups.length}</span></summary><div className="legend-scroll">{visibleGroups.map(g => <button className="legend-item" aria-pressed={filters.group === g.id} key={g.id} onClick={() => update({ group: filters.group === g.id ? "all" : g.id, focus: null })} title={`Filter ${g.name}`}><i style={{ background: g.color }}/><span>{g.name}</span><small>{g.visible}</small></button>)}</div></details>
      <p className="legend-method">Color follows the most frequent primary-topic field in each researcher’s sampled work, not inferred communities.</p>
    </aside>}
    {!researcher && <button className="connectome-legend-toggle" aria-label="Color and affiliation legend" aria-expanded={legendOpen} onClick={() => { setLegendOpen(v => !v); setPanelOpen(false); }}><span className="palette-dots" aria-hidden="true"><i/><i/><i/></span>Color & affiliation <Icon name="chevron" size={13}/></button>}
    {coverageOpen && <aside className="coverage-panel panel" id="coverage-panel" aria-label="Dataset coverage">
      {coverage.corpus && <FreshnessNote/>}
      <div className="panel-heading"><span>Coverage & provenance</span><button className="icon-button" aria-label="Close dataset coverage" onClick={() => setCoverageOpen(false)}><Icon name="close"/></button></div>
      <h2>Coverage & provenance</h2>{coverage.corpus && <p><strong>Reconciled harvested corpus</strong><br/>{fmt(coverage.corpus.accepted)} accepted records; {fmt(coverage.corpus.eligible)} dated through {coverage.corpus.asOf}. {coverage.corpus.quarantined} records remain quarantined; {coverage.corpus.future} future-dated record is retained separately. {fmt(coverage.corpus.evidenceRows)} pair/work evidence rows support {fmt(coverage.links)} distinct pairs. All indexed work types; source coverage is incomplete. Historical affiliations do not verify current faculty.</p>}<p>{fmt(coverage.publications)} publications with a direct Vanderbilt University affiliation.{coverage.sampling && ` Seeded year-stratified sample across ${Object.keys(coverage.sampling.years).length} years, not an institutional output trend.`} This source collection does not represent Vanderbilt’s entire research ecosystem.</p>
      <dl className="coverage-grid"><div><dt>Publications</dt><dd>{fmt(coverage.publications)}</dd></div><div><dt>Research topics</dt><dd>{fmt(coverage.topics)}</dd></div><div><dt>Researchers</dt><dd>{fmt(coverage.researchers)}</dd></div><div><dt>VU affiliation</dt><dd>{fmt(coverage.vu)}</dd></div><div><dt>VUMC, no VU observed</dt><dd>{fmt(coverage.vumc)}</dd></div><div><dt>Other external</dt><dd>{fmt(coverage.external)}</dd></div><div><dt>Unresolved affiliation</dt><dd>{fmt(coverage.unknown)}</dd></div><div><dt>Institutions</dt><dd>{fmt(coverage.institutions)}</dd></div></dl>
      <p><strong>Publication dates</strong><br/>{date(coverage.from)} – {date(coverage.to)}</p><p><strong>Snapshot retrieved</strong><br/>{date(coverage.retrieved)}</p>
      <p>{fmt(coverage.links)} observed pairwise links. {coverage.omitted} consortium publications retain bylines but omit pairwise expansion. {coverage.unresolved} unresolved authorships are not invented as nodes.</p>
      {graph && <p>Showing {graph.nodes.length} of {fmt(graph.eligible)} filter-matching researchers and {fmt(graph.links.length)} of {fmt(graph.totalLinks)} links between selected nodes. Hard caps: 800 nodes / 2,400 links.</p>}
      <p>VU and VUMC are separate institutions. Affiliation is historical publication evidence, not current employment. Grouping is based on OpenAlex topic fields; spatial proximity is a layout effect, not a scientific measure.</p>
      <p>Each neuron is a real researcher; every branch follows an observed coauthorship. Branching, glow, depth, and selected light traces are visual encodings, not biological anatomy, research activity, or an inferred relationship. Larger cores reflect sampled publication and coauthor counts.</p><p className="review-note">Source metadata is validated. Manual source review: {coverage.manualReview}. No inferred collaboration recommendations are shown.</p>
      <Link className="source-link" href="/atlas">Open the collaboration & discovery atlas <Icon name="arrow" size={14}/></Link>
      <a className="source-link" href="/about">Data rights, privacy & corrections <Icon name="arrow" size={14}/></a>
      <a className="source-link" href="https://openalex.org/institutions/I200719446" target="_blank" rel="noreferrer">OpenAlex metadata · CC0 declaration <Icon name="arrow" size={14}/></a>
    </aside>}
    <nav className="scene-controls" aria-label="3D view controls">
      <button className="icon-button" aria-label="Zoom in" title="Zoom in" onClick={() => setZoom(v => Math.abs(v) + 1)}><Icon name="plus"/></button>
      <button className="icon-button" aria-label="Zoom out" title="Zoom out" onClick={() => setZoom(v => -(Math.abs(v) + 1))}><Icon name="minus"/></button>
      <span/>
      <button className="icon-button" aria-label="Fit network" title="Fit the entire visible network" onClick={() => setReset(r => r + 1)}><Icon name="focus"/></button>
      <button className="icon-button" aria-label={paused ? "Resume layout" : "Pause layout"} title={paused ? "Resume layout" : "Pause layout"} onClick={() => setPaused(v => !v)}><Icon name={paused ? "play" : "pause"}/></button>
      <span/><button className={`signal-button ${signals ? "active" : ""}`} aria-label="Toggle selected connection signals" aria-pressed={signals} title="Light traces highlight selected coauthorships; they do not represent live activity." onClick={() => setSignals(v => !v)}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M2 12h5l3-7 4 14 3-7h5"/></svg>Signals</button>
    </nav>
    <div className="interaction-hint"><span className="desktop-hint">Drag to rotate · Scroll to zoom · Right-drag to pan</span><span className="touch-hint">Drag to rotate · Two fingers to zoom / pan</span></div>
    {presentation && <>
      <div className="presentation-heading"><strong>Neuravium</strong><span>Research connectome</span></div>
      <button id="exit-presentation" className="presentation-exit" aria-label="Exit presentation mode" onClick={() => setPresentation(false)}><Icon name="present" size={17}/>Exit presentation <kbd>Esc</kbd></button>
      <div className="presentation-context"><span>{fmt(coverage.publications)} source publications · {graph?.nodes.length ?? 0} researchers shown</span><span>Limited source coverage. Independent, unofficial project; not affiliated with or endorsed by Vanderbilt University.</span></div>
      <span className="sr-only" role="status">Presentation mode. Press Escape to return, or Command or Control K to search.</span>
    </>}
    <footer className="app-footer"><span><span className="footer-symbol">•</span> {coverage.corpus ? "Reconciled" : "Limited"} {fmt(coverage.publications)}-publication {coverage.corpus ? "corpus" : "pilot"} · {date(coverage.from)} – {date(coverage.to)}</span><span>Independent, unofficial project. Not affiliated with or endorsed by Vanderbilt University.</span></footer>
  </main>;
}
