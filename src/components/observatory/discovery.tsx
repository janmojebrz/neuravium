"use client";
import { useState } from "react";
import type { Atlas } from "@/lib/observatory/types";
import { ViewHeading } from "@/components/interface/chrome";
import { Icon } from "@/components/genome/icons";
import { useIntelligence } from "./use-intelligence";
import { ConcentrationEvidence, ConnectorEvidence, MentorEvidence, PairEvidence } from "./intelligence-evidence";
import "./intelligence.css";
const modes = [
  { id: "connections", name: "Potential cross-field connections", method: "pairs" },
  { id: "similar", name: "Similar interests · no joint work", method: "pairs" },
  { id: "connectors", name: "Observed cross-field connectors", method: "connectors" },
  { id: "concentrations", name: "Sampled research concentrations", method: "concentrations" },
  { id: "mentors", name: "Undergraduate mentor leads", method: "mentors" },
] as const;
type Mode = typeof modes[number]["id"];
export function Discovery({ data, onPerson }: { data: Atlas; onPerson: (id: string) => void }) {
  const { data: engine, error, retry } = useIntelligence(data.snapshot);
  const [mode, setMode] = useState<Mode>("connections"), [index, setIndex] = useState(0), [methodOpen, setMethodOpen] = useState(false);
  const pairs = engine ? mode === "similar" ? engine.similar : engine.connections : [], selected = pairs[index];
  const pairMode = mode === "connections" || mode === "similar";
  const method = modes.find(m => m.id === mode)!.method;
  return <section className="discovery-layout intelligence-workspace">
    <ViewHeading title="Interdisciplinary discovery" description="Explore research connections, concentrations and potential mentor leads.">
      <span className="suggestion-badge">{pairMode ? "Suggested · not observed" : mode === "mentors" ? "Research leads · unverified roles" : "Observed source evidence"}</span>
      <button className="control-button" aria-expanded={methodOpen} onClick={() => setMethodOpen(v => !v)}><Icon name="info" size={14}/>Scoring method</button>
    </ViewHeading>
    <div className="inline-controls intelligence-controls"><label className="compact-select"><select aria-label="Intelligence analysis" value={mode} onChange={e => { setMode(e.target.value as Mode); setIndex(0); }}>{modes.map(m => <option key={m.id} value={m.id}>{data.coverage.corpus && m.id === "concentrations" ? "Indexed research concentrations" : m.name}</option>)}</select></label>
      {pairMode && !!pairs.length && <label className="compact-select"><select aria-label="Suggested connection" value={index} onChange={e => setIndex(Number(e.target.value))}>{pairs.map((s, i) => <option key={`${s.a.id}-${s.b.id}`} value={i}>{i + 1}. {s.a.name} / {s.b.name}</option>)}</select></label>}
    </div>
    {methodOpen && engine && <div className="discovery-method"><Icon name="source" size={18}/><div><strong>How this analysis is calculated</strong><p>{engine.methods[method]}</p><p>{engine.scope.indexed.toLocaleString("en-US")} indexed researcher IDs; 800 is the render cap. {engine.scope.eligiblePeople.toLocaleString("en-US")} classified, identity-unflagged VU candidates. Reported ORCID conflicts affect {engine.scope.identityFlagged.toLocaleString("en-US")} identities across all affiliations; these remain searchable but are excluded from person-based shortlists. Manual source/identity review is pending.</p></div></div>}
    {error && <div className="discovery-main" role="alert">{error} <button className="subtle-action" onClick={retry}>Retry analysis</button></div>}
    {!engine && !error && <div className="discovery-main" role="status">Loading evidence from the validated local dataset…</div>}
    {engine && <div className="discovery-main">
      {pairMode && (selected ? <div key={`${mode}-${index}`}><PairEvidence pair={selected} data={data} onPerson={onPerson}/><div className="suggestion-navigation"><button disabled={index === 0} onClick={() => setIndex(i => i - 1)}>← Previous</button><span>{index + 1} of {pairs.length} evidence-backed suggestions</span><button disabled={index === pairs.length - 1} onClick={() => setIndex(i => i + 1)}>Next connection →</button></div></div> : <p>No candidate pair meets the documented evidence thresholds.</p>)}
      {mode === "connectors" && <ConnectorEvidence values={engine.connectors} data={data} onPerson={onPerson}/>}
      {mode === "concentrations" && <ConcentrationEvidence value={engine.concentrations} data={data}/>}
      {mode === "mentors" && <MentorEvidence initial={engine.mentors} data={data} onPerson={onPerson}/>}
    </div>}
    <div className="workspace-note"><Icon name="info" size={14}/><span>{data.coverage.corpus ? "Harvested corpus" : "Limited pilot"} · all indexed researchers remain searchable outside the rendered network. Shared topics suggest research interests, not feasibility or consent. No joint work in represented bylines does not establish no collaboration elsewhere. Mentorship and current roles are unverified.</span></div>
  </section>;
}
