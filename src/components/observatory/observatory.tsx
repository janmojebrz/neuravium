"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { Atlas } from "@/lib/observatory/types";
import type { GenomeData } from "@/lib/genome/types";
import { unpackGenome, type GenomeTransport } from "@/lib/genome/transport";
import { REMOTE_THRESHOLD } from "@/lib/genome/projections";
import { fieldColor } from "@/lib/genome/connectome";
import { ProductHeader } from "@/components/interface/chrome";
import { FreshnessNote } from "@/components/interface/freshness-note";
import { ResearchSearch } from "@/components/interface/research-search";
import { Profile } from "@/components/genome/profile";
import { Icon } from "@/components/genome/icons";
import "@/components/genome/connectome.css";

const CollaborationAtlas = dynamic(() => import("./atlas").then(m => m.CollaborationAtlas));
const Footprint = dynamic(() => import("./footprint").then(m => m.Footprint));
const Evolution = dynamic(() => import("./evolution").then(m => m.Evolution));
const Discovery = dynamic(() => import("./discovery").then(m => m.Discovery));
const views = [{ id: "atlas", label: "Collaboration atlas" }, { id: "footprint", label: "Global footprint" }, { id: "evolution", label: "Evolution" }, { id: "discovery", label: "Discovery" }] as const;
type View = typeof views[number]["id"];
const getView = (): View => { const id = location.hash.slice(1); return views.some(v => v.id === id) ? id as View : "atlas"; };
const subscribe = (cb: () => void) => { window.addEventListener("hashchange", cb); return () => window.removeEventListener("hashchange", cb); };
const serverView = (): View => "atlas";
const fmt = (n: number) => n.toLocaleString("en-US");

export function Observatory({ data }: { data: Atlas }) {
  const router = useRouter();
  const view = useSyncExternalStore(subscribe, getView, serverView);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [genome, setGenome] = useState<GenomeData | null>(null);
  const [personId, setPersonId] = useState<string | null>(null), [profileLoading, setProfileLoading] = useState(false), [loadError, setLoadError] = useState("");
  const request = useRef<Promise<GenomeData> | null>(null);
  const profileRequest = useRef(0);
  const remote = data.coverage.publications > REMOTE_THRESHOLD;
  const [profileRoot, setProfileRoot] = useState<string | null>(null);
  const person = (!remote || profileRoot === personId) ? genome?.researchers.find(p => p.id === personId) : undefined;
  const themed = useMemo(() => ({ ...data, fields: data.fields.map(f => ({ ...f, color: fieldColor(f.id) })) }), [data]);
  async function ensureGenome() {
    if (genome) return genome;
    request.current ??= fetch("/api/genome").then(async r => {
      if (!r.ok) throw new Error("Researcher records could not be loaded.");
      const value = unpackGenome(await r.json() as GenomeTransport);
      return { ...value, groups: value.groups.map(g => ({ ...g, color: fieldColor(g.id) })) };
    }).catch(e => { request.current = null; throw e; });
    const value = await request.current; setGenome(value); return value;
  }
  async function openPerson(id: string) {
    const version = ++profileRequest.current;
    setPersonId(id); setLoadError(""); setProfileLoading(true);
    try {
      if (remote) {
        const response = await fetch(`/api/genome/profile/${encodeURIComponent(id)}`);
        if (!response.ok) throw new Error("Profile unavailable");
        const value = unpackGenome(await response.json() as GenomeTransport);
        if (version !== profileRequest.current) return;
        setGenome({ ...value, groups: value.groups.map(g => ({ ...g, color: fieldColor(g.id) })) }); setProfileRoot(id);
      } else await ensureGenome();
    } catch { if (version === profileRequest.current) setLoadError("Researcher records could not be loaded. Select the researcher again to retry."); }
    finally { if (version === profileRequest.current) setProfileLoading(false); }
  }
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (personId) setPersonId(null);
      else if (coverageOpen) { setCoverageOpen(false); document.querySelector<HTMLButtonElement>('[aria-label="Dataset coverage and methodology"]')?.focus(); }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [coverageOpen, personId]);
  return <main className={`observatory obs-neural vandy-ui view-${view}`} data-interface="workbench">
    <a className="skip-link" href="#atlas-content" onClick={e => { e.preventDefault(); document.getElementById("atlas-content")?.focus(); }}>Skip to research content</a>
    <ProductHeader corpus={!!data.coverage.corpus} active={view} publications={data.coverage.corpus?.accepted ?? data.coverage.publications} coverageOpen={coverageOpen} onCoverage={() => setCoverageOpen(v => !v)}/>
    <ResearchSearch remote={remote} data={genome} onSelect={openPerson} onActivate={() => { setLoadError(""); if (remote) return; ensureGenome().catch(() => setLoadError("The researcher index could not be loaded. Focus search to retry.")); }} error={loadError}/>
    <div id="atlas-content" tabIndex={-1} className="atlas-content">
      {view === "atlas" && <CollaborationAtlas data={themed}/>}{view === "footprint" && <Footprint data={themed}/>}{view === "evolution" && <Evolution data={themed}/>}{view === "discovery" && <Discovery data={themed} onPerson={openPerson}/>}
    </div>
    {coverageOpen && <aside className="atlas-coverage" aria-label="Dataset methodology">{data.coverage.corpus && <FreshnessNote/>}<div className="drawer-heading"><span>Coverage & provenance</span><button aria-label="Close coverage" onClick={() => setCoverageOpen(false)}><Icon name="close"/></button></div><h2>Coverage & provenance</h2>{data.coverage.corpus && <p><strong>Reconciled corpus</strong><br/>{data.coverage.corpus.accepted.toLocaleString("en-US")} accepted records, of which {data.coverage.corpus.eligible.toLocaleString("en-US")} dated through {data.coverage.corpus.asOf} feed these analyses. {data.coverage.corpus.quarantined} quarantined and {data.coverage.corpus.future} future-dated record are excluded from analytical denominators. All indexed work types; historical bylines do not verify current faculty. Source coverage is incomplete.</p>}<p>This is a limited {data.coverage.publications}-publication {data.coverage.corpus ? "source corpus" : "pilot"}. {data.coverage.corpus ? "It contains the reconciled direct-VU OpenAlex harvest across all available years; this is source coverage, not a complete institutional bibliography." : data.coverage.sampling ? "It is year-stratified with a fixed seed; yearly counts reflect sample allocation, not university output." : "This is newest-first coverage."} It is not Vanderbilt’s entire research ecosystem.</p><dl><div><dt>Publications</dt><dd>{data.coverage.publications}</dd></div><div><dt>Researchers</dt><dd>{fmt(data.coverage.researchers)}</dd></div><div><dt>Primary fields</dt><dd>{data.fields.length}</dd></div><div><dt>VU affiliation observed</dt><dd>{fmt(data.coverage.vu)}</dd></div></dl><h3>Actual publication dates</h3><p>{data.coverage.from} to {data.coverage.to}<br/>Collected {data.coverage.retrieved.slice(0, 10)}. Historical coverage is incomplete.</p><h3>What the views mean</h3><p>Atlas groups follow researchers’ most frequent primary-topic fields in represented works. Publication-date counts use each work’s own primary field. Neither grouping establishes departments or current employment. The connectome shows observed coauthorship, with schematic neural styling.</p><h3>Observed vs. suggested</h3><p>Atlas ribbons count shared bylines. Discovery scores compare source topics and are explicitly suggestions. No suggestion claims no prior collaboration outside the indexed corpus.</p><p>VU and VUMC are distinct. Affiliations are publication evidence, not current employment. {data.coverage.omitted} consortium papers omit pairwise network links; aggregate byline views include them.</p><p>Only {data.geography.locations.length} institution locations have curated coordinate references; other institutions are not guessed onto the globe. Manual publication source review: <strong>{data.coverage.review}</strong>.</p><a href="/about">Data rights, privacy & corrections</a><br/><a href="https://openalex.org/institutions/I200719446" target="_blank" rel="noreferrer">OpenAlex source · CC0 ↗</a></aside>}
    {person && genome && <Profile key={person.id} researcher={person} data={genome} onClose={() => setPersonId(null)} onSelect={openPerson} onNeighborhood={() => router.push(`/network?researcher=${person.id}`)} visible={false}/>}
    {profileLoading && <div className="profile-loading" role="status">Loading researcher evidence…</div>}{loadError && <div className="profile-loading" role="alert">{loadError}<button onClick={() => setLoadError("")}>Dismiss</button></div>}
    <footer className="observatory-footer"><span className="pilot-status"><i/>{data.coverage.corpus ? "Eligible corpus" : "Limited pilot"} · {fmt(data.coverage.publications)} publications</span><span>{data.coverage.from} – {data.coverage.to} · OpenAlex metadata</span><span>Independent, unofficial project. Not affiliated with or endorsed by Vanderbilt University.</span></footer>
  </main>;
}
