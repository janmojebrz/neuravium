"use client";
import { useState } from "react";
import type { Atlas } from "@/lib/observatory/types";
import { useIntelligence } from "./use-intelligence";
import { Evidence, percent } from "./intelligence-evidence";
import "./intelligence.css";

export function TopicSignals({ data, onField }: { data: Atlas; onField: (id: string) => void }) {
  const { data: engine, error, retry } = useIntelligence(data.snapshot);
  const [index, setIndex] = useState(0), trend = engine?.trends, topic = trend?.topics[index];
  return <details className="analytical-insight"><summary>{data.coverage.corpus ? "Rising indexed topic shares" : "Rising sampled topic shares"}{trend ? ` · ${trend.topics.length}` : ""}</summary>
    {error && <p role="alert">{error} <button className="subtle-action" onClick={retry}>Retry analysis</button></p>}
    {!engine && !error && <p role="status">Loading local topic analysis…</p>}
    {trend && <><p className="method-note">{trend.reason}</p>{trend.supported && <p className="method-note">{trend.earlierYears[0]}–{trend.earlierYears.at(-1)} versus {trend.laterYears[0]}–{trend.laterYears.at(-1)}. Denominators: {trend.earlierTotal} / {trend.laterTotal} {data.coverage.corpus ? "eligible indexed" : "sampled"} works.</p>}
      {!!trend.topics.length && <><label className="control-label" htmlFor="rising-topic">Topic evidence</label><select id="rising-topic" value={index} onChange={e => setIndex(Number(e.target.value))}>{trend.topics.map((t, i) => <option key={t.id} value={i}>{t.name}</option>)}</select></>}
      {topic && <div key={topic.id}><h3>{topic.name}</h3><p className="method-note">{topic.earlier} / {trend.earlierTotal} ({percent(topic.earlierShare)}) → {topic.later} / {trend.laterTotal} ({percent(topic.laterShare)}). Gain: {(topic.gain * 100).toFixed(2)} percentage points; {topic.ratio === null ? "no earlier represented work" : `${topic.ratio.toFixed(2)}× earlier represented share`}. Present in {topic.years} later years.</p><button className="subtle-action" onClick={() => onField(topic.field)}>Highlight this scientific field</button><Evidence data={data} ids={topic.evidenceEarlier} title="Earlier window"/><Evidence data={data} ids={topic.evidenceLater} title="Later window"/></div>}
      {trend.supported && !topic && <p>No topic meets the minimum support and rising-share thresholds. No emerging finding is inferred.</p>}
      <h3>Method and limitations</h3><p className="method-note">{engine!.methods.trends}</p>
    </>}
  </details>;
}

export function CountryPatterns({ data }: { data: Atlas }) {
  const { data: engine, error, retry } = useIntelligence(data.snapshot), [code, setCode] = useState("");
  const value = engine?.international, country = value?.countries.find(c => c.code === code) ?? value?.countries[0];
  return <details className="analytical-insight"><summary>International collaboration patterns</summary>
    {error && <p role="alert">{error} <button className="subtle-action" onClick={retry}>Retry analysis</button></p>}
    {!engine && !error && <p role="status">Loading local country evidence…</p>}
    {value && <><p className="method-note">{value.count.toLocaleString("en-US")} / {data.coverage.publications.toLocaleString("en-US")} {data.coverage.corpus ? "eligible indexed" : "sampled"} works ({percent(value.share)}) contain a resolved non-US institution. Each work counts once in this union; country shares overlap.</p>
      <label className="control-label" htmlFor="country-pattern">Inspect a byline country</label><select id="country-pattern" value={country?.code ?? ""} onChange={e => setCode(e.target.value)}>{value.countries.map(c => <option key={c.code} value={c.code}>{c.name} · {c.count} works</option>)}</select>
      {country && <div key={country.code}><h3>{country.name}</h3><p className="method-note">{country.count} / {data.coverage.publications} {data.coverage.corpus ? "eligible indexed" : "sampled"} works ({percent(country.share)}), including any represented institution in this country. Geographic evidence is available even where campus coordinates are not curated.</p><Evidence data={data} ids={country.papers} title="Country byline evidence" query={{kind:"country",id:country.code}}/></div>}
      <details><summary>All international source publications</summary><Evidence data={data} ids={value.papers} title="Distinct international works" query={{kind:"international"}}/></details>
      <h3>Method and limitations</h3><p className="method-note">{engine!.methods.international} {data.geography.unknownCountry} institutions have unresolved countries. {data.coverage.corpus ? "Counts reflect harvested source coverage with overlapping countries; future/quarantined records are excluded." : "Counts reflect equal-year sampling."}</p>
    </>}
  </details>;
}
