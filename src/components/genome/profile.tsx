"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GenomeData, Researcher } from "@/lib/genome/types";
import { workTypeLabel } from "@/lib/genome/publication";
import { Icon } from "./icons";

export const affiliationLabel = { vu: "VU byline observed", vumc: "VUMC · no VU affiliation observed", external: "External byline observed", unknown: "Affiliation unresolved" };
const compact = (id: string) => id.split("/").at(-1);

export function Profile({ researcher, data, onClose, onSelect, onNeighborhood, visible }: {
  researcher: Researcher; data: GenomeData; onClose: () => void; onSelect: (id: string) => void;
  onNeighborhood: () => void; visible: boolean;
}) {
  const [tab, setTab] = useState<"publications" | "collaborators">("publications");
  const [extra, setExtra] = useState(0);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      const target = previous?.isConnected ? previous : document.getElementById('researcher-search');
      target?.focus({ preventScroll: true });
    };
  }, []);
  const { works, topics, collaborators } = useMemo(() => {
    const workIds = new Set(researcher.publications);
    const works = data.publications.filter(p => workIds.has(p.id)).sort((a, b) => b.date.localeCompare(a.date));
    const counts = new Map<string, number>();
    works.forEach(w => w.topics.forEach(t => counts.set(t, (counts.get(t) ?? 0) + 1)));
    const researchers = new Map(data.researchers.map(r => [r.id, r]));
    const collaborators = data.links.filter(e => e.source === researcher.id || e.target === researcher.id)
      .map(e => ({ researcher: researchers.get(e.source === researcher.id ? e.target : e.source)!, weight: e.weight }))
      .sort((a, b) => b.weight - a.weight || a.researcher.name.localeCompare(b.researcher.name));
    return { works, topics: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5), collaborators };
  }, [researcher, data]);
  const group = data.groups.find(g => g.id === researcher.group)!;
  return <aside className="profile panel" aria-label="Researcher profile">
    <div className="panel-heading"><span><i className="selection-marker" style={{ background: group.color }}/>Selected researcher</span><button ref={closeButton} className="icon-button" aria-label="Close researcher profile" onClick={onClose} title="Close researcher (Esc)"><Icon name="close"/></button></div>
    <div className="profile-intro">
      <span className={`affiliation-tag ${researcher.affiliation}`}>{researcher.affiliation === "vu" && <span className="gold-dot"/>}{affiliationLabel[researcher.affiliation]}</span>
      <h2>{researcher.name}</h2>
      <p className="field-caption"><i style={{ background: group.color }}/>{group.name}</p>
      <p className="profile-note">Affiliations observed on represented publications. Current employment is not verified. OpenAlex profiles can merge or split people in error.</p>
      {researcher.identityReview === "reported-orcid-conflict" && <p className="profile-note"><strong>Identity review required:</strong> this source ID has a reported ORCID conflict. Verify publication ownership before using its counts or relationships.</p>}
      <div className="profile-metrics" title="Counts describe the loaded profile evidence, which can be bounded; they are not verified career totals."><span><strong>{works.length.toLocaleString('en-US')}</strong>publications in profile</span><span><strong>{collaborators.length.toLocaleString('en-US')}</strong>linked coauthors</span></div>
      <button className="primary-button" onClick={onNeighborhood}><Icon name="focus"/>{visible ? "Explore neighborhood" : "Show in network"}</button>
      <a className="source-link" href={`https://openalex.org/${researcher.id}`} target="_blank" rel="noreferrer">OpenAlex profile · {researcher.id} <Icon name="arrow" size={14}/></a>
      <a className="source-link" href="/about#corrections">Data rights & corrections <Icon name="arrow" size={14}/></a>
      <details className="affiliations"><summary>Observed institutions ({researcher.institutions.length})</summary>
        {researcher.institutions.map(id => <p key={id}><a href={`https://openalex.org/${id}`} target="_blank" rel="noreferrer">{data.institutions[id]}</a></p>)}
        {!researcher.institutions.length && <p>No resolved institution in these bylines.</p>}
      </details>
      {topics.length > 0 && <div className="topic-tags" aria-label="Observed research topics">{topics.slice(0, 2).map(([id]) => <span key={id}>{data.topics[id]?.name || compact(id)}</span>)}</div>}
      {topics.length > 2 && <details className="affiliations extra-topics"><summary>{topics.length - 2} more research topics</summary><div className="topic-tags">{topics.slice(2).map(([id]) => <span key={id}>{data.topics[id]?.name || compact(id)}</span>)}</div></details>}
    </div>
    <div className="profile-tabs" role="tablist" aria-label="Researcher details" onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? "publications" : event.key === "End" ? "collaborators" : tab === "publications" ? "collaborators" : "publications";
      setTab(next); setExtra(0); document.getElementById(next === "publications" ? "pub-tab" : "coauthor-tab")?.focus();
    }}>
      <button role="tab" tabIndex={tab === "publications" ? 0 : -1} id="pub-tab" aria-controls="profile-results" aria-selected={tab === "publications"} onClick={() => { setTab("publications"); setExtra(0); }}>Publications <small>{works.length}</small></button>
      <button role="tab" tabIndex={tab === "collaborators" ? 0 : -1} id="coauthor-tab" aria-controls="profile-results" aria-selected={tab === "collaborators"} onClick={() => { setTab("collaborators"); setExtra(0); }}>Coauthors <small>{collaborators.length}</small></button>
    </div>
    <div className="profile-results" id="profile-results" role="tabpanel" aria-labelledby={tab === "publications" ? "pub-tab" : "coauthor-tab"}>
      {tab === "publications" ? works.slice(0, 8 + extra).map(w => <article className="publication" key={w.id}>
        <div className="publication-meta"><time>{w.date}{w.future ? " · Future-dated" : ""}</time><span>{w.type && `${workTypeLabel(w.type)} · `}{w.citations === null ? "Citations unavailable" : `${w.citations} citations`}</span></div>
        <a href={w.doi?.startsWith("https://doi.org/") ? w.doi : `https://openalex.org/${w.id}`} target="_blank" rel="noreferrer">{w.title || "Untitled publication"}</a>
        <p>{w.topics.slice(0, 2).map(id => data.topics[id]?.name).filter(Boolean).join(" / ")}</p>
        {w.type === "retraction" && <p className="omission-note">Source-classified retraction notice; check publisher context. This does not establish an author’s conduct or another work’s status.</p>}
        {w.pairwiseOmitted && <p className="omission-note">Consortium byline retained; pairwise coauthor links omitted.</p>}
      </article>) : <>
        <p className="coauthor-note">Shared publication evidence in the indexed pairwise graph. Consortium omissions can make this list incomplete.</p>
        {collaborators.slice(0, 20 + extra).map(c => <button className="researcher-result" key={c.researcher.id} onClick={() => onSelect(c.researcher.id)}>
          <span><strong>{c.researcher.name}</strong><small>{affiliationLabel[c.researcher.affiliation]}</small></span><span className="shared-count">{c.weight}<small>shared</small></span>
        </button>)}
        {!collaborators.length && <p className="empty-note">No pairwise links in the represented graph. See publication bylines for consortium collaborators.</p>}
      </>}
      {(tab === "publications" ? works.length > 8 + extra : collaborators.length > 20 + extra) && <button className="text-button" onClick={() => setExtra(n => n + 50)}>Show next {Math.min(50, tab === "publications" ? works.length - 8 - extra : collaborators.length - 20 - extra)} {tab}</button>}
    </div>
  </aside>;
}
