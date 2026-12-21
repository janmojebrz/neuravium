import { reviewedGeography } from "./geographic-policy.ts";
import type { GenomeData, Researcher } from "../genome/types.ts";
import type { Atlas, AtlasField, AtlasPaper, AtlasPerson, Concentration, GeoLocation, Suggestion } from "./types.ts";

export type Work = { id: string; primary_topic_id: string | null; publication_date: string; authorships: { researcher_id: string | null; institution_ids: string[] }[] };
export type Topic = { id: string; display_name: string; field: { id: string; display_name: string }; domain: { display_name: string } };
export type Institution = { id: string; display_name: string; country_code: string | null };
export type Location = Omit<GeoLocation, "count" | "papers">;
const short = (id: string) => id.split("/").at(-1)!;
export const abbreviations: Record<string, string> = {
  "Earth and Planetary Sciences": "Earth sciences", "Biochemistry, Genetics and Molecular Biology": "Molecular biology", "Physics and Astronomy": "Physics & astronomy",
  "Economics, Econometrics and Finance": "Economics & finance", "Pharmacology, Toxicology and Pharmaceutics": "Pharmacology",
  "Agricultural and Biological Sciences": "Biological sciences", "Immunology and Microbiology": "Immunology", "Business, Management and Accounting": "Business",
};
const palette = ["#d0b384", "#a7bdb1", "#819da7", "#b9b0a4", "#a498b2", "#9caf7d", "#b68f7b", "#83aaa5"];
const unique = <T,>(values: T[]) => [...new Set(values)];
export function buildAtlas(data: GenomeData, works: Work[], topics: Topic[], institutions: Institution[], locations: Location[], verifiedOn: string): Atlas {
  const sourceTopics = new Map(topics.map(t => [t.id, t]));
  const sourceWorks = new Map(works.map(w => [short(w.id), w]));
  const byPerson = new Map(data.researchers.map(r => [r.id, r]));
  const papers: AtlasPaper[] = data.publications.map(p => {
    const source = sourceWorks.get(p.id)!;
    return { id: p.id, type:p.type, title: p.title, date: p.date, citations: p.citations, doi: p.doi, topics: p.topics, primaryTopic: source.primary_topic_id ? short(source.primary_topic_id) : null,
      field: source.primary_topic_id ? sourceTopics.get(source.primary_topic_id)?.field?.id ?? "unclassified" : "unclassified" };
  });
  const primaryGroups = new Map<string, AtlasPaper[]>();
  for (const p of papers) { if (!primaryGroups.has(p.field)) primaryGroups.set(p.field, []); primaryGroups.get(p.field)!.push(p); }
  const ranked = [...primaryGroups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const fieldTopics = new Map<string, Topic[]>();
  topics.forEach(t => { if (t.field) { if (!fieldTopics.has(t.field.id)) fieldTopics.set(t.field.id, []); fieldTopics.get(t.field.id)!.push(t); } });
  const primaryCounts = new Map<string, number>();
  works.forEach(w => { if (w.primary_topic_id) primaryCounts.set(w.primary_topic_id, (primaryCounts.get(w.primary_topic_id) ?? 0) + 1); });
  // Schematic packed regions. Geometry expresses density, never geographic/semantic distance.
  const fields: AtlasField[] = ranked.map(([id, fieldPapers], rank) => {
    const ts = fieldTopics.get(id) ?? [];
    const x = rank === 0 ? -30 : Math.cos(rank * 2.399963) * (90 + Math.sqrt(rank) * 43);
    const y = rank === 0 ? 12 : Math.sin(rank * 2.399963) * (75 + Math.sqrt(rank) * 31);
    const radius = 33 + Math.sqrt(fieldPapers.length) * 3.8;
    const seeds = ts.filter(t => primaryCounts.has(t.id)).sort((a, b) => primaryCounts.get(b.id)! - primaryCounts.get(a.id)! || a.id.localeCompare(b.id));
    // Every peak corresponds to an actual primary topic; no synthetic tail concentration.
    const concentrations: Concentration[] = seeds.map((t, i) => ({ id: short(t.id), name: t.display_name,
      count: primaryCounts.get(t.id)!, x: x + Math.cos(i * 2.399963) * Math.sqrt(i / Math.max(seeds.length, 1)) * radius * 0.7,
      y: y + Math.sin(i * 2.399963) * Math.sqrt(i / Math.max(seeds.length, 1)) * radius * 0.6, radius: 17 + Math.sqrt(primaryCounts.get(t.id)!) * 2.4 }));
    const fieldPaperIds = new Set(fieldPapers.map(p => p.id));
    const people = data.researchers.filter(r => r.affiliation === "vu" && r.publications.some(pid => fieldPaperIds.has(pid)))
      .sort((a, b) => b.publications.length - a.publications.length || a.id.localeCompare(b.id));
    return { id, name: ts[0]?.field.display_name ?? "Unclassified", short: abbreviations[ts[0]?.field.display_name] ?? ts[0]?.field.display_name ?? "Unclassified",
      domain: ts[0]?.domain?.display_name ?? "Unclassified", color: palette[rank % palette.length], count: fieldPapers.length, researchers: people.length,
      x, y, radius, papers: fieldPapers.map(p => p.id), people: people.slice(0, 30).map(person), topics: concentrations };
  });
  const pairs = new Map<string, Set<string>>();
  for (const p of data.publications) {
    const groupMembers = new Map<string, number>();
    for (const id of p.researchers) { const r = byPerson.get(id); if (r && r.group !== "unclassified") groupMembers.set(r.group, (groupMembers.get(r.group) ?? 0) + 1); }
    const ids = [...groupMembers.keys()].sort();
    ids.forEach((a, i) => ids.slice(i).forEach(b => {
      if (a === b && groupMembers.get(a)! < 2) return;
      const key = `${a}|${b}`; if (!pairs.has(key)) pairs.set(key, new Set()); pairs.get(key)!.add(p.id);
    }));
  }
  // Countries/institutions are counted once per publication, not once per author.
  const institutionPapers = new Map<string, Set<string>>();
  for (const w of works) for (const iid of unique(w.authorships.flatMap(a => a.institution_ids.map(short)))) {
    if (!institutionPapers.has(iid)) institutionPapers.set(iid, new Set()); institutionPapers.get(iid)!.add(short(w.id));
  }
  const countryPapers = new Map<string, Set<string>>(), countryInstitutions = new Map<string, number>();
  let internationalCount = 0, unknownCountry = 0;
  for (const i of institutions) {
    if (!institutionPapers.has(short(i.id))) continue;
    if (!i.country_code) { unknownCountry++; continue; }
    if (i.country_code !== "US") internationalCount++;
    if (!countryPapers.has(i.country_code)) countryPapers.set(i.country_code, new Set());
    for (const pid of institutionPapers.get(short(i.id))!) countryPapers.get(i.country_code)!.add(pid);
    countryInstitutions.set(i.country_code, (countryInstitutions.get(i.country_code) ?? 0) + 1);
  }
  const institutionIndex = new Map(institutions.map(i => [short(i.id), i]));
  const verified = locations.filter(l => {
    const i = institutionIndex.get(l.id);
    if (!i || i.display_name !== l.name || i.country_code !== l.country || !institutionPapers.has(l.id)) return false;
    if (!Number.isFinite(l.latitude) || Math.abs(l.latitude) > 90 || !Number.isFinite(l.longitude) || Math.abs(l.longitude) > 180 || !l.source_url.startsWith("https://")) throw new Error("Invalid reference coordinate");
    return true;
  }).map(l => ({ ...l, count: institutionPapers.get(l.id)!.size, papers: [...institutionPapers.get(l.id)!].sort() }));
  const dateRange: Atlas["days"] = [];
  const resolution = (Date.parse(data.coverage.to) - Date.parse(data.coverage.from)) / 86400000 > 730 ? "year" : "day";
  const countsByDate = new Map<string, Record<string, number>>();
  for (const p of papers) {
    const key = resolution === "year" ? p.date.slice(0, 4) + "-01-01" : p.date;
    if (!countsByDate.has(key)) countsByDate.set(key, {});
    const counts = countsByDate.get(key)!; counts[p.field] = (counts[p.field] ?? 0) + 1;
  }
  const first = resolution === "year" ? data.coverage.from.slice(0, 4) + "-01-01" : data.coverage.from;
  for (let day = new Date(first + "T12:00:00Z"); day.toISOString().slice(0, 10) <= data.coverage.to; resolution === "year" ? day.setUTCFullYear(day.getUTCFullYear() + 1) : day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10), counts = countsByDate.get(date) ?? {};
    dateRange.push({ date, counts, total: Object.values(counts).reduce((s, n) => s + n, 0) });
  }
  const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
  return { snapshot: data.snapshot, fields, papers, topics: Object.fromEntries(topics.map(t => [short(t.id), t.display_name])),
    collaborations: [...pairs].map(([key, papers]) => ({ a: key.split("|")[0], b: key.split("|")[1], count: papers.size, papers: [...papers].sort() })),
    days: dateRange, resolution, discovery: discover(data),
    geography: reviewedGeography({ locations: verified, countries: [...countryPapers].map(([code, pids]) => ({ code, name: countryNames.of(code) ?? code, count: pids.size, institutions: countryInstitutions.get(code)!, papers: [...pids] })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
      institutionCount: institutionPapers.size, internationalCount, unknownCountry, unmapped: institutionPapers.size - verified.length, verifiedOn }),
    coverage: { publications: papers.length, researchers: data.researchers.length, vu: data.coverage.vu, from: data.coverage.from, to: data.coverage.to, retrieved: data.coverage.retrieved, omitted: data.coverage.omitted, review: data.coverage.manualReview, sampling: data.coverage.sampling } };
}
function person(r: Researcher): AtlasPerson { return { id: r.id, name: r.name, field: r.group, publications: r.publications.length, affiliation: r.affiliation }; }

export function discover(data: GenomeData): Atlas["discovery"] {
  const people = data.researchers.filter(r => r.affiliation === "vu" && r.group !== "unclassified");
  const papers = new Map(data.publications.map(p => [p.id, p]));
  const sets = people.map(r => new Set(r.publications.flatMap(pid => papers.get(pid)?.topics ?? [])));
  const inverted = new Map<string, number[]>();
  sets.forEach((topics, i) => topics.forEach(t => { if (!inverted.has(t)) inverted.set(t, []); inverted.get(t)!.push(i); }));
  const weight = (t: string) => 1 + Math.log((people.length + 1) / ((inverted.get(t)?.length ?? 0) + 1));
  const candidates = new Set<string>();
  const workSets = people.map(r => new Set(r.publications));
  let candidateTopics = 0;
  for (const ids of inverted.values()) {
    if (ids.length < 2 || ids.length > 75) continue;
    candidateTopics++;
    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
      const i = ids[a], j = ids[b];
      if (people[i].group === people[j].group || people[i].publications.some(p => workSets[j].has(p))) continue;
      candidates.add(`${Math.min(i, j)}:${Math.max(i, j)}`);
    }
  }
  const suggestions: Suggestion[] = [];
  for (const key of candidates) {
    const [i, j] = key.split(":").map(Number), shared = [...sets[i]].filter(t => sets[j].has(t));
    if (shared.length < 2) continue;
    const common = shared.reduce((s, t) => s + weight(t), 0), union = unique([...sets[i], ...sets[j]]).reduce((s, t) => s + weight(t), 0);
    shared.sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
    const evidence = (r: Researcher) => r.publications.filter(pid => papers.get(pid)?.topics.some(t => shared.includes(t))).slice(0, 3);
    suggestions.push({ a: person(people[i]), b: person(people[j]), score: common / union, shared, evidenceA: evidence(people[i]), evidenceB: evidence(people[j]) });
  }
  suggestions.sort((a, b) => b.score - a.score || b.shared.length - a.shared.length || a.a.id.localeCompare(b.a.id) || a.b.id.localeCompare(b.b.id));
  // Bound output and avoid one researcher dominating the shortlist.
  const used = new Map<string, number>(), selected: Suggestion[] = [];
  for (const s of suggestions) { if ((used.get(s.a.id) ?? 0) >= 2 || (used.get(s.b.id) ?? 0) >= 2) continue;
    selected.push(s); for (const id of [s.a.id, s.b.id]) used.set(id, (used.get(id) ?? 0) + 1); if (selected.length === 12) break; }
  return { suggestions: selected, eligibleResearchers: people.length, candidateTopics,
    method: "VU byline affiliations only; different dominant fields; at least 2 shared source topics; no shared publication anywhere in the pilot, including consortium bylines. Candidates arise from topics associated with 2–75 eligible researchers. Rank: IDF-weighted topic-set Jaccard, not a probability. At most 2 suggestions per researcher; top 12 only. Past collaboration outside this pilot is unknown." };
}

export function densityAt(x: number, y: number, fields: AtlasField[]) {
  let density = 0;
  for (const f of fields) for (const topic of f.topics) {
    const d2 = (x - topic.x) ** 2 + (y - topic.y) ** 2;
    density += topic.count * Math.exp(-d2 / (2 * topic.radius ** 2));
  }
  return density;
}
export const terrainHeight = (density: number) => 23 * Math.log1p(density);
