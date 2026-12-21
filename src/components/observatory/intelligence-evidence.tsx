"use client";
import { useEffect, useMemo, useState } from "react";
import type { Atlas, AtlasPerson, Suggestion } from "@/lib/observatory/types";
import type { Connector, Intelligence, MentorResults } from "@/lib/intelligence/types";
import { samePrintedName } from "@/lib/genome/identity";
import { RemotePaperList } from "./remote-evidence";
import type { EvidenceQuery } from "@/lib/genome/corpus";
import { PaperList } from "./evidence";

export const percent = (n: number) => `${(n * 100).toFixed(2)}%`;
export function Evidence({ data, ids, title, query }: { data: Atlas; ids: string[]; title: string; query?: EvidenceQuery }) {
  const byId = useMemo(() => new Map(data.papers.map(p => [p.id, p])), [data.papers]);
  const selected = [...new Set(ids)].flatMap(id => { const paper = byId.get(id); return paper ? [paper] : []; });
  return <div><h3>{title} · {data.coverage.corpus ? ids.length || "Source" : selected.length} works</h3>{data.coverage.corpus ? <RemotePaperList query={query ?? {kind:"ids",ids}} limit={3}/> : <PaperList papers={selected} limit={3}/>}</div>;
}
export function Person({ value, data, onPerson }: { value: AtlasPerson; data: Atlas; onPerson: (id: string) => void }) {
  return <button className="discovery-person" onClick={() => onPerson(value.id)}><small>{value.affiliation === "vu" ? "VU byline observed" : value.affiliation === "vumc" ? "VUMC · no observed VU" : "External byline"} / {data.fields.find(f => f.id === value.field)?.short ?? "Unclassified"}</small><h2>{value.name}</h2><span>{value.publications} {data.coverage.corpus ? "indexed publications" : "sampled publications"} · Open profile ↗</span></button>;
}
export function PairEvidence({ pair, data, onPerson }: { pair: Suggestion; data: Atlas; onPerson: (id: string) => void }) {
  return <><div className="discovery-pair"><Person value={pair.a} data={data} onPerson={onPerson}/><div className="overlap-seal"><svg width="90" height="65" viewBox="0 0 90 65" aria-hidden="true"><circle cx="32" cy="32" r="25" fill="none" stroke="#ab91ec"/><circle cx="57" cy="32" r="25" fill="#a08bed12" stroke="#79abc9"/></svg><strong>{pair.shared.length}</strong><small>shared topics</small></div><Person value={pair.b} data={data} onPerson={onPerson}/></div>
    {samePrintedName(pair.a.name,pair.b.name) && <p className="method-note"><strong>Name ambiguity:</strong> these different source IDs have the same displayed name and may be duplicate or conflated profiles. Verify identity before interpreting this suggestion.</p>}
    <div className="shared-topics">{pair.shared.map(id => <span key={id}>{data.topics[id]}</span>)}</div><div className="similarity-explanation"><strong>{pair.score.toFixed(3)}</strong><span>IDF-weighted topic overlap<br/><small>Shared / union topic weights. No joint publication between these source IDs in the represented bylines; prior collaboration elsewhere and real-person identity are unverified.</small></span></div>
    <div className="evidence-columns"><Evidence data={data} ids={pair.evidenceA} title={`Evidence from ${pair.a.name}`}/><Evidence data={data} ids={pair.evidenceB} title={`Evidence from ${pair.b.name}`}/></div></>;
}
export function ConnectorEvidence({ values, data, onPerson }: { values: Connector[]; data: Atlas; onPerson: (id: string) => void }) {
  const [index, setIndex] = useState(0), selected = values[index];
  if (!selected) return <p className="method-note">No connector meets the stated support and witness requirements.</p>;
  return <><label className="compact-select"><select aria-label="Cross-field connector" value={index} onChange={e => setIndex(Number(e.target.value))}>{values.map((v, i) => <option key={v.person.id} value={i}>{i + 1}. {v.person.name}</option>)}</select></label><div className="discovery-pair"><Person value={selected.person} data={data} onPerson={onPerson}/><div className="overlap-seal"><strong>{selected.balance.toFixed(3)}</strong><small>field balance</small></div><div><p>{selected.degree} classified, identity-unflagged coauthors across {selected.fields.length} fields.</p><p className="method-note">Rank score {selected.score.toFixed(3)} = field balance × ln(1 + coauthors). Not global betweenness.</p></div></div>
    <div className="shared-topics">{selected.fields.map(f => <span key={f.id}>{data.fields.find(x => x.id === f.id)?.short ?? f.id} · {f.count} coauthors</span>)}</div><p className="method-note">Observed brokerage example: both researchers below share publications with {selected.person.name}, but no joint byline with each other occurs in the indexed bylines. This does not prove the disciplines are otherwise disconnected.</p>
    <div className="evidence-columns" key={selected.person.id}><div><Person value={selected.a} data={data} onPerson={onPerson}/><Evidence data={data} ids={selected.evidenceA} title={`Shared with ${selected.person.name}`}/></div><div><Person value={selected.b} data={data} onPerson={onPerson}/><Evidence data={data} ids={selected.evidenceB} title={`Shared with ${selected.person.name}`}/></div></div></>;
}
export function ConcentrationEvidence({ value, data }: { value: Intelligence["concentrations"]; data: Atlas }) {
  const [kind, setKind] = useState<"fields" | "topics">("fields"), [index, setIndex] = useState(0);
  const rows = value[kind], selected = rows[index];
  if (!selected) return <p>No classified concentration is available.</p>;
  return <><div className="inline-controls"><label className="compact-select"><select aria-label="Concentration grouping" value={kind} onChange={e => { setKind(e.target.value as typeof kind); setIndex(0); }}><option value="fields">Primary scientific fields</option><option value="topics">Primary topics · top 30</option></select></label><label className="compact-select"><select aria-label="Research concentration" value={index} onChange={e => setIndex(Number(e.target.value))}>{rows.map((r, i) => <option key={r.id} value={i}>{r.name} · {r.count}</option>)}</select></label></div>
    <h2>{selected.name}</h2><div className="similarity-explanation"><strong>{percent(selected.share)}</strong><span>{selected.count.toLocaleString("en-US")} / {data.coverage.publications.toLocaleString("en-US")} {data.coverage.corpus ? "indexed publications" : "sampled publications"}<br/><small>Primary {kind === "fields" ? "field" : "topic"}; one assignment per work. Source concentration, not institutional market share or quality.</small></span></div><div className="evidence-columns"><div><h3>How this is calculated</h3><p className="method-note">{data.coverage.corpus ? "Distinct eligible accepted works with this primary classification, divided by all eligible dated records including unclassified works. Future-dated and quarantined records are excluded. This is harvested source coverage, not audited university output." : "Count distinct works with this primary classification, divided by all sampled works, including unclassified works. Years are sampled equally. Disciplines with more indexed output are not sampled proportionately."}</p></div><Evidence key={selected.id} data={data} ids={selected.papers} title="Classification evidence" query={{kind:kind==="fields"?"field":"topic",id:selected.id}}/></div></>;
}
export function MentorEvidence({ initial, data, onPerson }: { initial: MentorResults; data: Atlas; onPerson: (id: string) => void }) {
  const [query, setQuery] = useState(""), [field, setField] = useState("all"), [selection, setSelection] = useState(0);
  const [result, setResult] = useState({ key: "|all", value: initial }), [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const key = `${query}|${field}`, current = result.key === key ? result.value : null;
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const q = new URLSearchParams({ mode: "mentors", q: query, field });
      fetch(`/api/intelligence?${q}`, { signal: abort.signal }).then(async response => {
        if (!response.ok) throw new Error("Mentor query unavailable");
        const value = await response.json() as MentorResults;
        if (!abort.signal.aborted) { setResult({ key: `${query}|${field}`, value }); setError(""); }
      }).catch(e => { if (e.name !== "AbortError") setError("Mentor leads could not be loaded. Retry this interest search."); });
    }, 180);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query, field, attempt]);
  const selected = current?.results[selection];
  return <><div className="inline-controls"><label className="compact-select">Interest <input aria-label="Mentor research interest" type="search" maxLength={128} placeholder="e.g. cancer, robotics, economics" value={query} onChange={e => { setQuery(e.target.value); setSelection(0); }}/></label><label className="compact-select"><select aria-label="Mentor discipline" value={field} onChange={e => { setField(e.target.value); setSelection(0); }}><option value="all">All disciplines</option>{data.fields.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label></div>
    <p className="method-note">Research leads for undergraduates. Direct-VU publication evidence since {initial.from}; current appointment, supervision and openings are unverified. All indexed work types contribute to counts; retraction notices are labelled, but article withdrawal status is unverified. Counts do not measure mentor or research quality. Verify an official lab/department page and source publications before contacting anyone.</p>
    {error && <p role="alert">{error} <button className="subtle-action" onClick={() => setAttempt(n => n + 1)}>Retry mentor search</button></p>}
    {!current && !error && <p role="status">Matching interests to {data.coverage.corpus ? "indexed publications" : "sampled publications"}…</p>}
    {current && <><p className="method-note">{current.total} matching leads · showing top {current.results.length}. Ordered by matching direct-VU paper count, latest VU byline date, then ID. This is not a mentorship-quality ranking.</p>{!!current.results.length && <label className="compact-select"><select aria-label="Potential mentor lead" value={selection} onChange={e => setSelection(Number(e.target.value))}>{current.results.map((v, i) => <option key={v.person.id} value={i}>{v.person.name} · {v.matchedWorks} matching works</option>)}</select></label>}{!current.results.length && <p>No supported leads match these topic keywords and discipline. Try a broader source-topic term; no missing candidates are invented.</p>}</>}
    {selected && <div key={selected.person.id}><div className="discovery-pair"><Person value={selected.person} data={data} onPerson={onPerson}/><div/><div><p>{selected.matchedWorks} matching publications; {selected.vuWorks} direct-VU {data.coverage.corpus ? "indexed" : "sampled"} works.</p><p className="method-note">Latest direct-VU byline: {selected.latestVu}. This is a historical publication date, not a verified current role.</p></div></div><div className="shared-topics">{selected.matchedTopics.map(id => <span key={id}>{data.topics[id]}</span>)}</div><Evidence data={data} ids={selected.papers} title="Read these source publications"/></div>}
  </>;
}
