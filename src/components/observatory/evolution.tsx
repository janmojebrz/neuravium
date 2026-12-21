"use client";
import { useState } from "react";
import type { Atlas } from "@/lib/observatory/types";
import { RemotePaperList, useEvidenceCount } from "./remote-evidence";
import { PaperList } from "./evidence";
import { ViewHeading } from "@/components/interface/chrome";
import { Icon } from "@/components/genome/icons";
import { TopicSignals } from "./analytical-insights";
export function Evolution({ data }: { data: Atlas }) {
  const yearly = data.resolution === "year";
  const [field, setField] = useState("all");
  const [day, setDay] = useState<number | null>(null);
  const width = 820, height = 340, max = Math.max(...data.days.map(d => d.total)), step = width / (Math.max(1, data.days.length - 1));
  const stacks = data.days.map(() => 0);
  const layers = [...data.fields].reverse().map(f => {
    const bottom = [...stacks]; data.days.forEach((d, i) => { stacks[i] += d.counts[f.id] ?? 0; });
    const points = data.days.map((_, i) => `${i * step},${height - stacks[i] / max * height}`);
    const lower = data.days.map((_, i) => `${i * step},${height - bottom[i] / max * height}`).reverse();
    return { field: f, path: `M${points.join("L")}L${lower.join("L")}Z` };
  });
  const selected = day === null ? null : data.days[day];
  const query={kind:"date",year:selected?.date.slice(0,4),field};
  const total=useEvidenceCount(!!data.coverage.corpus && !!selected,query);
  const matching = data.papers.filter(p => (!selected || (yearly ? p.date.slice(0, 4) === selected.date.slice(0, 4) : p.date === selected.date)) && (field === "all" || p.field === field));
  return <section className="analysis-layout evolution-layout">
    <ViewHeading title="Publication timeline" description="Inspect source publication dates and represented disciplines.">
      <span className="view-metric"><strong>{data.days.length}</strong> {yearly ? data.coverage.corpus ? "indexed years" : "sampled years" : "calendar days"}</span><span className="status-label">Partial history</span>
      <label className="compact-select"><Icon name="layers" size={15}/><select aria-label="Highlight timeline field" value={field} onChange={e => setField(e.target.value)}><option value="all">All scientific fields</option>{data.fields.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    </ViewHeading><div className="analysis-plane">
    <div className="evolution-stage"><div className="chart-intro"><h2>{yearly ? (data.coverage.corpus ? "Indexed publications by year" : "Sampled publications by year") : "Publication dates"}</h2><span>{selected ? `${yearly ? selected.date.slice(0, 4) : selected.date} · ${data.coverage.corpus ? total ?? "…" : matching.length} matching works` : `${data.coverage.from} – ${data.coverage.to}`}</span></div><svg viewBox="-50 -30 900 430" role="img" aria-label={`Stacked ${yearly ? "yearly" : "daily"} publication counts by scientific field within indexed source coverage`} onPointerMove={e => { const bounds = e.currentTarget.getBoundingClientRect(); const x = (e.clientX - bounds.left) / bounds.width * 900 - 50; setDay(Math.max(0, Math.min(data.days.length - 1, Math.round(x / step)))); }}>
      {[0, 0.25, 0.5, 0.75, 1].map(t => <g key={t}><line x1="0" x2={width} y1={height * (1 - t)} y2={height * (1 - t)} stroke="#ffffff15"/><text x="-13" y={height * (1 - t) + 4} textAnchor="end" fill="#88968d" fontSize="12">{Math.round(max * t).toLocaleString('en-US')}</text></g>)}
      {layers.map(l => <path key={l.field.id} d={l.path} fill={l.field.color} fillOpacity={field === "all" || field === l.field.id ? 0.78 : 0.08} stroke="#0c0d16" strokeWidth="0.6"><title>{`${l.field.name}: ${l.field.count} primary-field publications`}</title></path>)}
      {day !== null && <line x1={day * step} x2={day * step} y1="0" y2={height} stroke="#f3e8d2" strokeDasharray="3 4"/>}
      {[...new Set(Array.from({ length: 5 }, (_, i) => Math.round(i * (data.days.length - 1) / 4)))].map(i => <text key={i} x={i * step} y={height + 29} textAnchor={i === 0 ? "start" : i === data.days.length - 1 ? "end" : "middle"} fill="#9aa69e" fontSize="12">{yearly ? data.days[i].date.slice(0, 4) : data.days[i].date.slice(5).replace("-", "/")}</text>)}
    </svg><label className="timeline-slider">Inspect publication date<input type="range" min="0" max={data.days.length - 1} value={day ?? 0} onChange={e => setDay(Number(e.target.value))}/></label><div className="evolution-legend">{data.fields.slice(0, 7).map(f => <button key={f.id} className={field === f.id ? "active" : ""} onClick={() => setField(v => v === f.id ? "all" : f.id)}><i style={{ background: f.color }}/>{f.short}</button>)}</div><p className="chart-caption">Smaller fields are included in the stack. No extrapolation, annual totals, or growth rates are inferred.</p></div>
    <aside className="evidence-rail"><TopicSignals data={data} onField={id => { setField(id); setDay(null); }}/><div className="inspector-caption"><Icon name="source" size={15}/><span>Date evidence</span><span className="evidence-status">Observed</span></div><p className="section-kicker">Publication-date evidence</p><h2>{selected ? yearly ? selected.date.slice(0, 4) : selected.date : "Explore the observed window"}</h2><p>{selected ? `${data.coverage.corpus ? total ?? "…" : matching.length} matching ${data.coverage.corpus ? "indexed" : "sampled"} publications in this date bin.` : `Move across the chart or use the date slider to inspect the actual publications behind a ${yearly ? "year" : "day"}.`}</p>{selected ? (data.coverage.corpus ? <RemotePaperList key={selected.date+field} query={query} limit={5}/> : <PaperList key={selected.date} papers={matching} limit={5}/>) : <div className="window-facts"><span>First observed<strong>{data.coverage.from}</strong></span><span>Last observed<strong>{data.coverage.to}</strong></span><span>Collected<strong>{data.coverage.retrieved.slice(0, 10)}</strong></span></div>}</aside></div><div className="workspace-note"><Icon name="info" size={14}/><span>{data.coverage.corpus ? "Harvested OpenAlex source coverage is retrospective and incomplete. The current year is partial; future and quarantined records are excluded from this chart. Counts are not audited university output." : yearly ? "Year-stratified seeded sample: annual counts reflect the sampling allocation, not total university output. No growth or decline can be inferred." : "Incomplete newest-first coverage. Daily counts do not establish university growth or decline."}</span></div>
  </section>;
}
