"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath } from "d3-geo";
import type { Atlas } from "@/lib/observatory/types";
import { RemotePaperList } from "./remote-evidence";
import { PaperList } from "./evidence";
import { ViewHeading } from "@/components/interface/chrome";
import { Icon } from "@/components/genome/icons";
import { CountryPatterns } from "./analytical-insights";
export function Footprint({ data }: { data: Atlas }) {
  const [land, setLand] = useState<unknown>(null);
  useEffect(() => { const abort = new AbortController(); fetch("/geo/world-land.geojson", { signal: abort.signal }).then(r => { if (!r.ok) throw new Error("Basemap unavailable"); return r.json(); }).then(setLand).catch(() => {}); return () => abort.abort(); }, []);
  const [rotation, setRotation] = useState<[number, number]>([25, -22]);
  const [zoom, setZoom] = useState(1), [selected, setSelected] = useState("I40120149");
  const pointer = useRef<{ x: number; y: number; rotation: [number, number] } | null>(null);
  const projection = useMemo(() => geoOrthographic().rotate(rotation).scale(235 * zoom).translate([330, 300]).clipAngle(90), [rotation, zoom]);
  const path = geoPath(projection), center: [number, number] = [-rotation[0], -rotation[1]];
  const visible = (lon: number, lat: number) => geoDistance(center, [lon, lat]) < Math.PI / 2;
  const locations = data.geography.locations, origin = locations.find(l => l.id === "I200719446")!;
  const institution = locations.find(l => l.id === selected) ?? locations[0];
  const paperIds = new Set(institution.papers);
  return <section className="analysis-layout footprint-layout">
    <ViewHeading title="Global footprint" description="Institutional coauthorship in Vanderbilt-affiliated source records.">
      <span className="view-metric"><strong>{data.geography.countries.length}</strong> countries in bylines</span><span className="view-metric"><strong>{data.geography.internationalCount.toLocaleString('en-US')}</strong> international institutions</span>
    </ViewHeading><div className="analysis-plane">
    <div className="globe-stage"><svg viewBox="0 0 660 620" role="group" aria-label="Draggable globe of verified institutional collaboration locations" onPointerDown={e => { pointer.current = { x: e.clientX, y: e.clientY, rotation }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { if (!pointer.current) return; const p = pointer.current; setRotation([p.rotation[0] + (e.clientX - p.x) * 0.3, Math.max(-75, Math.min(75, p.rotation[1] - (e.clientY - p.y) * 0.25))]); }} onPointerUp={() => { pointer.current = null; }} onPointerCancel={() => { pointer.current = null; }}>
      <defs><radialGradient id="globe-shade" cx="35%" cy="30%"><stop offset="0" stopColor="#1b2035"/><stop offset="1" stopColor="#090c16"/></radialGradient><clipPath id="sphere-clip"><circle cx="330" cy="300" r={235 * zoom}/></clipPath></defs>
      <circle cx="330" cy="300" r={235 * zoom + 10} fill="none" stroke="#a395df22"/><path d={path({ type: "Sphere" }) ?? ""} fill="url(#globe-shade)" stroke="#9ba1cc55"/>
      <g clipPath="url(#sphere-clip)">{land !== null && <path d={path(land) ?? ""} fill="#292d44" stroke="#7b82a766" strokeWidth="0.65"/>}<path d={path(geoGraticule10()) ?? ""} fill="none" stroke="#9ca6d8" strokeWidth="0.55" opacity="0.2"/>
        {locations.filter(l => l.id !== origin.id && l.id !== "I901861585").map(l => { const interpolate = geoInterpolate([origin.longitude, origin.latitude], [l.longitude, l.latitude]);
          const line = { type: "LineString", coordinates: Array.from({ length: 60 }, (_, i) => interpolate(i / 59)) };
          return <path key={l.id} d={path(line) ?? ""} fill="none" stroke={selected === l.id ? "#bba7ff" : "#8f98e2"} opacity={selected === l.id ? 0.9 : 0.34} strokeWidth={selected === l.id ? 2 : 0.85}/>;
        })}
        {locations.filter(l => l.id !== "I901861585" && visible(l.longitude, l.latitude)).map(l => { const p = projection([l.longitude, l.latitude]); const r = l.id === origin.id ? 5 : 2.5 + Math.sqrt(l.count) * 0.5;
          return <g key={l.id} role="button" tabIndex={0} aria-label={`Inspect ${l.name}, ${l.count} shared publications`} className="globe-marker" onClick={() => setSelected(l.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(l.id); } }}>
            <circle cx={p[0]} cy={p[1]} r={r + 6} fill="#a88eee22"/><circle cx={p[0]} cy={p[1]} r={r} fill={l.id === origin.id ? "#d4b67c" : "#9fcbef"} stroke="#d3d4f0" strokeWidth="0.8"/><title>{`${l.name}: ${l.count} shared works`}</title>{(selected === l.id || l.id === origin.id) && <text x={p[0] + (p[0] > 330 ? -13 : 13)} y={p[1] - 7} textAnchor={p[0] > 330 ? "end" : "start"} fill="#eee8dc" fontSize="12">{l.id === origin.id ? "Vanderbilt · Nashville" : l.name}</text>}</g>;
        })}</g>
      <text x="330" y="583" textAnchor="middle" fill="#84918a" fontSize="11">Drag to rotate · representative campus / city coordinates</text>
    </svg><div className="inline-controls"><button onClick={() => setRotation(r => [r[0] - 30, r[1]])} aria-label="Rotate globe west">←</button><button onClick={() => setZoom(z => Math.min(1.5, z + 0.15))} aria-label="Zoom globe in">+</button><button onClick={() => setZoom(z => Math.max(0.7, z - 0.15))} aria-label="Zoom globe out">−</button><button onClick={() => { setRotation([25, -22]); setZoom(1); }}>Reset globe</button><button onClick={() => setRotation(r => [r[0] + 30, r[1]])} aria-label="Rotate globe east">→</button></div></div>
    <aside className="evidence-rail"><CountryPatterns data={data}/><div className="inspector-caption"><Icon name="globe" size={15}/><span>Institution evidence</span><span className="evidence-status">Observed</span></div><p className="section-kicker">Geographic evidence</p><label htmlFor="institution-select" className="muted">Verified location</label><select id="institution-select" value={institution.id} onChange={e => { setSelected(e.target.value); const l = locations.find(x => x.id === e.target.value)!; setRotation([-l.longitude, -l.latitude]); }}>{locations.map(l => <option value={l.id} key={l.id}>{l.name}</option>)}</select><h2>{institution.name}</h2><p>{institution.count.toLocaleString('en-US')} distinct shared publications.</p><p className="coordinate-note">{institution.latitude.toFixed(4)}°, {institution.longitude.toFixed(4)}°<br/>{institution.precision}</p><a className="source-reference" href={institution.source_url} target="_blank" rel="noreferrer">Coordinate source ↗</a><>{data.coverage.corpus ? <RemotePaperList key={institution.id} query={{kind:"institution",id:institution.id}} limit={2}/> : <PaperList key={institution.id} papers={data.papers.filter(p => paperIds.has(p.id))} limit={2}/>}</>
      <h3>Country presence in bylines</h3><div className="country-ranking">{data.geography.countries.slice(0, 10).map(c => <div key={c.code}><span>{c.name}</span><strong>{c.count}</strong><i style={{ width: `${c.count / data.coverage.publications * 100}%` }}/></div>)}</div><p className="method-note">Countries count distinct publications, with overlap. {data.geography.unknownCountry} institutions have unresolved countries. Location sources checked {data.geography.verifiedOn}.</p></aside></div><div className="workspace-note"><Icon name="info" size={14}/><span>{locations.length} sourced campus/city positions; {data.geography.unmapped.toLocaleString("en-US")} institutions remain unmapped. Arcs show shared bylines, not travel or agreements. <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth land outlines</a>. Coordinate sources: <a href="https://help.openalex.org/access/pricing/" target="_blank" rel="noreferrer">OpenAlex · CC0</a>; <a href="https://www.geonames.org/export/" target="_blank" rel="noreferrer">GeoNames · CC BY 4.0</a>; <a href="https://open.canada.ca/en/open-government-licence-canada" target="_blank" rel="noreferrer">Canada NPRI · OGL–Canada</a>. <a href="/about#geography">Source credits</a>.</span></div>
  </section>;
}
