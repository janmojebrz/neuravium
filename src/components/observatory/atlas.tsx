"use client";
import { useMemo, useState } from "react";
import { chord, ribbon } from "d3-chord";
import type { Atlas } from "@/lib/observatory/types";
import { RemotePaperList, useEvidenceCount } from "./remote-evidence";
import { PaperList } from "./evidence";
import { ViewHeading } from "@/components/interface/chrome";
import { Icon } from "@/components/genome/icons";
// Subpixel rounding makes Node/browser trig output identical during hydration.
// Counts and arc angles remain unchanged.
const round = (n: number) => Number(n.toFixed(6));
const point = (a: number, r: number) => [round(Math.sin(a) * r), round(-Math.cos(a) * r)];
const stablePath = (path: string | null | undefined) => path?.replace(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi, n => String(round(Number(n))));
function ringPath(start: number, end: number, inner: number, outer: number) {
  const a = point(start, outer), b = point(end, outer), c = point(end, inner), d = point(start, inner), large = end - start > Math.PI ? 1 : 0;
  return `M${a}A${outer},${outer} 0 ${large} 1 ${b}L${c}A${inner},${inner} 0 ${large} 0 ${d}Z`;
}
export function CollaborationAtlas({ data }: { data: Atlas }) {
  const [within, setWithin] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null), [pair, setPair] = useState<[string, string] | null>(null);
  const diagram = useMemo(() => {
    const pairs = data.collaborations.filter(c => within || c.a !== c.b);
    const fields = data.fields.filter(f => pairs.some(c => c.a === f.id || c.b === f.id));
    const index = new Map(fields.map((f, i) => [f.id, i]));
    const matrix = fields.map(() => fields.map(() => 0));
    pairs.forEach(c => { const a = index.get(c.a), b = index.get(c.b); if (a === undefined || b === undefined) return; matrix[a][b] = c.count; if (a !== b) matrix[b][a] = c.count; });
    const chords = chord().padAngle(0.035).sortSubgroups((a, b) => b - a)(matrix);
    const labels = chords.groups.map(g => {
      const angle = (g.startAngle + g.endAngle) / 2;
      return { index: g.index, angle, right: angle < Math.PI, y: point(angle, 255)[1] };
    });
    // Spread small-sector labels vertically without changing the measured arc widths.
    for (const right of [true, false]) {
      const side = labels.filter(l => l.right === right).sort((a, b) => a.y - b.y);
      side.forEach((l, i) => { l.y = Math.max(l.y, i ? side[i - 1].y + 18 : -295); });
      for (let i = side.length - 1; i >= 0; i--) side[i].y = Math.min(side[i].y, i === side.length - 1 ? 295 : side[i + 1].y - 18);
    }
    return { fields, chords, labels };
  }, [data, within]);
  const relevant = data.collaborations.filter(c => within || c.a !== c.b).filter(c => pair ? [c.a, c.b].sort().join("|") === [...pair].sort().join("|") : focus ? c.a === focus || c.b === focus : true);
  const ids = [...new Set(relevant.flatMap(c => c.papers))];
  const idSet = new Set(ids);
  const query = {kind:"collaboration",id:pair?.[0] ?? focus ?? "all",other:pair?.[1],within:String(within)};
  const total = useEvidenceCount(!!data.coverage.corpus,query);
  const count = data.coverage.corpus ? total ?? "…" : ids.length;
  const countLabel = typeof count === 'number' ? count.toLocaleString('en-US') : count;
  const name = (id: string) => data.fields.find(f => f.id === id)?.short ?? "Unclassified";
  return <section className="analysis-layout">
    <ViewHeading title="Collaboration atlas" description="Observed shared bylines across scientific fields.">
      <span className="view-metric"><strong>{data.collaborations.filter(c => c.a !== c.b).length}</strong> cross-field pairs</span>
      <label className="compact-select"><Icon name="layers" size={15}/><select aria-label="Focus collaboration field" value={focus ?? "all"} onChange={e => { setFocus(e.target.value === "all" ? null : e.target.value); setPair(null); }}><option value="all">All scientific fields</option>{diagram.fields.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      <button className="control-button" aria-pressed={within} onClick={() => { setWithin(v => !v); setFocus(null); setPair(null); }}>Within-field {within ? "on" : "off"}</button>
      <button className="control-button" onClick={() => { setFocus(null); setPair(null); }}>Reset</button>
    </ViewHeading>
    <div className="analysis-plane">
    <div className="chord-stage"><svg viewBox="-420 -350 840 700" role="group" aria-label="Circular collaboration atlas, ribbons weighted by shared publication count">
      <circle r="242" fill="none" stroke="#ffffff0a"/>
      {diagram.chords.map((c, i) => { const a = diagram.fields[c.source.index], b = diagram.fields[c.target.index]; const current = hover ?? focus; const dim = current && current !== a.id && current !== b.id;
        return <path key={i} d={stablePath(ribbon().radius(222)(c))} fill={a.color} fillOpacity={dim ? 0.015 : focus ? 0.48 : 0.3} stroke={a.color} strokeOpacity={dim ? 0.03 : 0.6} strokeWidth="0.5" className="chord-ribbon" onPointerEnter={() => setHover(a.id)} onPointerLeave={() => setHover(null)} tabIndex={0} role="button" aria-label={`${a.name} and ${b.name}: ${c.source.value} shared publications`} onClick={() => { setPair([a.id, b.id]); setFocus(a.id); }} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPair([a.id, b.id]); setFocus(a.id); } }}><title>{`${a.short} × ${b.short}: ${c.source.value} works`}</title></path>; })}
      {diagram.chords.groups.map(g => { const f = diagram.fields[g.index], label = diagram.labels[g.index], p = point(label.angle, 241), x = label.right ? 262 : -262;
        return <g key={f.id} className="chord-sector" tabIndex={0} role="button" aria-label={`Inspect ${f.name} collaborations`} onClick={() => { setFocus(f.id); setPair(null); }} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setFocus(f.id); setPair(null); } }}>
          <path d={ringPath(g.startAngle, g.endAngle, 228, 238)} fill={f.color} opacity={!focus || focus === f.id ? 1 : 0.32}/><path d={`M${p}L${x * 0.97},${label.y}L${x},${label.y}`} fill="none" stroke={f.color} strokeOpacity="0.35" strokeWidth="0.5"/><text x={x + (label.right ? 5 : -5)} y={label.y} textAnchor={label.right ? "start" : "end"} dominantBaseline="middle" fill={!focus || focus === f.id ? "#e5dfd3" : "#8f9c96"} fontSize="12">{f.short}</text></g>;
      })}
      <text y="-3" textAnchor="middle" className="chord-center-number">{countLabel}</text><text y="22" textAnchor="middle" className="chord-center-label">source publications</text>
    </svg><p className="chart-caption">Select a ribbon for its publications. Select an arc to follow a discipline.</p></div>
    <aside className="evidence-rail"><div className="inspector-caption"><Icon name="source" size={15}/><span>Evidence inspector</span><span className="evidence-status">Observed</span></div><p className="section-kicker">Observed collaboration</p><h2>{pair ? `${name(pair[0])} × ${name(pair[1])}` : focus ? name(focus) : within ? "All coauthorship" : "Cross-field coauthorship"}</h2><p>{countLabel} distinct publications support this selection. Same-field loops can be inspected separately.</p><>{data.coverage.corpus ? <RemotePaperList query={query} limit={6}/> : <PaperList papers={data.papers.filter(p => idSet.has(p.id))} limit={6}/>}</></aside></div>
    <div className="workspace-note"><Icon name="info" size={14}/><span>Ribbon width counts distinct shared works per field pair; arc totals can include a work more than once. Fields follow represented topics, not departments.</span></div>
  </section>;
}
