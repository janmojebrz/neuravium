import type { GenomeData, Researcher } from "../genome/types.ts";
import type { Atlas, AtlasPerson, Suggestion } from "../observatory/types.ts";
import type { Connector, Intelligence, Mentor, MentorResults } from "./types.ts";

const unique = <T,>(items: T[]) => [...new Set(items)];
const person = (r: Researcher): AtlasPerson => ({ id: r.id, name: r.name, field: r.group, publications: r.publications.length, affiliation: r.affiliation });
const nameKey = (s: string) => s.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en");
export type Engine = { overview: Intelligence; mentors: (query?: string, field?: string, limit?: number) => MentorResults };

export function buildIntelligence(data: GenomeData, atlas: Atlas, vuBylines: Map<string, Set<string>>, flagged: Set<string>): Engine {
  const papers = new Map(data.publications.map(p => [p.id, p]));
  const byPerson = new Map(data.researchers.map(r => [r.id, r]));
  const people = data.researchers.filter(r => r.affiliation === "vu" && r.group !== "unclassified" && !flagged.has(r.id));
  const works = new Map(data.researchers.map(r => [r.id, new Set(r.publications)]));
  const topics = new Map(people.map(r => [r.id, new Set(r.publications.flatMap(id => papers.get(id)?.topics ?? []))]));
  const inverted = new Map<string, number[]>();
  people.forEach((r, i) => topics.get(r.id)!.forEach(t => { if (!inverted.has(t)) inverted.set(t, []); inverted.get(t)!.push(i); }));
  const weight = (t: string) => 1 + Math.log((people.length + 1) / ((inverted.get(t)?.length ?? 0) + 1));
  const joint = (a: Researcher, b: Researcher) => a.publications.some(id => works.get(b.id)!.has(id));
  const sameOrcid = (a: Researcher, b: Researcher) => a.orcids.some(id => b.orcids.includes(id));
  const candidates = new Set<number>();
  let topicSeeds = 0, excludedBroadSeeds = 0;
  for (const ids of inverted.values()) {
    if (ids.length > 75) { excludedBroadSeeds++; continue; }
    if (ids.length < 2) continue;
    topicSeeds++;
    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) candidates.add(ids[a] * people.length + ids[b]);
  }
  const connections: Suggestion[] = [], similar: Suggestion[] = [];
  for (const key of candidates) {
    const a = people[Math.floor(key / people.length)], b = people[key % people.length];
    // Full publication membership includes consortium bylines, not only graph edges.
    if (joint(a, b) || sameOrcid(a, b)) continue;
    const ta = topics.get(a.id)!, tb = topics.get(b.id)!;
    const shared = [...ta].filter(t => tb.has(t)).sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
    if (shared.length < 2) continue;
    const numerator = shared.reduce((s, t) => s + weight(t), 0), denominator = unique([...ta, ...tb]).reduce((s, t) => s + weight(t), 0);
    const evidence = (r: Researcher) => r.publications.filter(id => papers.get(id)?.topics.some(t => shared.includes(t))).sort((a, b) => papers.get(b)!.date.localeCompare(papers.get(a)!.date) || a.localeCompare(b));
    const evidenceA = evidence(a), evidenceB = evidence(b);
    if (evidenceA.length < 2 || evidenceB.length < 2) continue;
    const pair = { a: person(a), b: person(b), score: numerator / denominator, shared, evidenceA, evidenceB };
    if (a.group !== b.group) connections.push(pair);
    similar.push(pair);
  }
  const shortlist = (pairs: Suggestion[]) => {
    pairs.sort((a, b) => b.score - a.score || b.shared.length - a.shared.length || a.a.id.localeCompare(b.a.id) || a.b.id.localeCompare(b.b.id));
    const used = new Map<string, number>(), result: Suggestion[] = [];
    for (const s of pairs) {
      if ((used.get(s.a.id) ?? 0) >= 2 || (used.get(s.b.id) ?? 0) >= 2) continue;
      result.push(s); for (const id of [s.a.id, s.b.id]) used.set(id, (used.get(id) ?? 0) + 1);
      if (result.length === 20) break;
    }
    return result;
  };

  const neighbors = new Map<string, Map<string, string[]>>();
  for (const e of data.links) for (const [a, b] of [[e.source, e.target], [e.target, e.source]]) {
    if (byPerson.get(a)?.affiliation !== "vu" || flagged.has(a) || flagged.has(b)) continue;
    if (!neighbors.has(a)) neighbors.set(a, new Map());
    neighbors.get(a)!.set(b, e.publications);
  }
  const ranked = people.flatMap(r => {
    const adjacent = neighbors.get(r.id), fields = new Map<string, number>();
    for (const id of adjacent?.keys() ?? []) { const field = byPerson.get(id)!.group; if (field !== "unclassified") fields.set(field, (fields.get(field) ?? 0) + 1); }
    const degree = [...fields.values()].reduce((a, b) => a + b, 0);
    if (degree < 5 || fields.size < 3) return [];
    const balance = 1 - [...fields.values()].reduce((sum, n) => sum + (n / degree) ** 2, 0);
    return [{ r, degree, balance, score: balance * Math.log1p(degree), fields: [...fields].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)) }];
  }).sort((a, b) => b.score - a.score || a.r.id.localeCompare(b.r.id));
  const connectors: Connector[] = [];
  // Bounded candidate inspection; the result is a ranked shortlist, not exhaustive betweenness.
  for (const candidate of ranked.slice(0, 200)) {
    const adjacent = neighbors.get(candidate.r.id)!;
    const ids = [...adjacent.keys()].filter(id => byPerson.get(id)!.group !== "unclassified").sort();
    let witness: [Researcher, Researcher] | null = null;
    for (let i = 0; i < ids.length && !witness; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = byPerson.get(ids[i])!, b = byPerson.get(ids[j])!;
      if (a.group !== b.group && !joint(a, b) && !sameOrcid(a, b)) { witness = [a, b]; break; }
    }
    if (!witness) continue;
    connectors.push({ person: person(candidate.r), score: candidate.score, balance: candidate.balance, degree: candidate.degree, fields: candidate.fields,
      a: person(witness[0]), b: person(witness[1]), evidenceA: adjacent.get(witness[0].id)!, evidenceB: adjacent.get(witness[1].id)! });
    if (connectors.length === 20) break;
  }

  const concentrations = {
    fields: atlas.fields.map(f => ({ id: f.id, name: f.name, field: f.id, count: f.count, share: f.count / atlas.papers.length, papers: f.papers })),
    topics: atlas.fields.flatMap(f => f.topics.map(t => ({ id: t.id, name: t.name, field: f.id, count: t.count, share: t.count / atlas.papers.length,
      papers: atlas.papers.filter(p => p.primaryTopic === t.id).map(p => p.id) }))).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)).slice(0, 30),
  };
  const trends = risingTopics(atlas);
  const internationalIds = new Set(atlas.geography.countries.filter(c => c.code !== "US").flatMap(c => c.papers));
  const countries = atlas.geography.countries.filter(c => c.code !== "US").map(c => ({ code: c.code, name: c.name, count: c.count, share: c.count / atlas.papers.length, papers: c.papers }));
  const recentFrom = `${Number(data.coverage.to.slice(0, 4)) - 2}-01-01`;
  const mentorPool = people.flatMap(r => {
    const vu = [...(vuBylines.get(r.id) ?? [])].filter(id => papers.has(id));
    const recent = vu.filter(id => papers.get(id)!.date >= recentFrom);
    if (vu.length < 2 || !recent.length) return [];
    return [{ r, vu, recent, latestVu: recent.map(id => papers.get(id)!.date).sort().at(-1)! }];
  });
  const mentors = (query = "", field = "all", limit = 20): MentorResults => {
    const tokens = nameKey(query.trim()).split(/\s+/).filter(Boolean);
    const matchedTopicIds = tokens.length ? new Set(Object.entries(data.topics).filter(([, t]) => tokens.every(word => nameKey(t.name).includes(word))).map(([id]) => id)) : null;
    const results: Mentor[] = mentorPool.flatMap(({ r, vu, recent, latestVu }) => {
      if (field !== "all" && r.group !== field) return [];
      // Every result requires direct VU authorship in a matching paper; topic aliases do not invent expertise.
      const matching = vu.filter(id => !matchedTopicIds || papers.get(id)!.topics.some(t => matchedTopicIds.has(t)));
      if (!matching.length) return [];
      return [{ person: person(r), latestVu, vuWorks: vu.length, matchedWorks: matching.length,
        matchedTopics: unique(matching.flatMap(id => papers.get(id)!.topics)).filter(t => !matchedTopicIds || matchedTopicIds.has(t)).slice(0, 8),
        papers: matching.sort((a, b) => papers.get(b)!.date.localeCompare(papers.get(a)!.date) || a.localeCompare(b)), recentCount: recent.length }];
    });
    results.sort((a, b) => b.matchedWorks - a.matchedWorks || b.latestVu.localeCompare(a.latestVu) || a.person.id.localeCompare(b.person.id));
    return { total: results.length, query: query.trim(), field, from: recentFrom, results: results.slice(0, Math.max(1, Math.min(20, limit))).map(({ person, latestVu, vuWorks, matchedWorks, matchedTopics, papers }) => ({ person, latestVu, vuWorks, matchedWorks, matchedTopics, papers })) };
  };
  const overview: Intelligence = { snapshot: data.snapshot, version: "1.0.0",
    scope: { indexed: data.researchers.length, vu: data.coverage.vu, renderCap: 800, identityFlagged: flagged.size, eligiblePeople: people.length, pairCandidates: candidates.size, topicSeeds, excludedBroadSeeds },
    methods: {
      pairs: "VU-byline identities with a classified dominant field and no reported ORCID conflict. Candidate pairs share a topic present in 2–75 eligible researchers; broader topics cannot seed a pair. Require at least two shared topics, supported by at least two distinct sampled publications per person. Score = sum IDF weights of shared topics / sum IDF weights of union topics; weight = 1 + ln((eligible people + 1)/(topic people + 1)). Full sampled bylines, including consortium works, exclude joint publications. Shared ORCIDs also exclude a pair. Rank by score, shared-topic count, then IDs; top 20, at most two pairs per person. Cross-field mode additionally requires different dominant fields. This is metadata similarity, not a probability or evidence they have never collaborated elsewhere.",
      connectors: "Classified, identity-unflagged observed pairwise coauthors are grouped by dominant sampled field. Require at least five such coauthors across three fields. Balance = 1 − sum((field coauthors / classified coauthors)²); rank = balance × ln(1 + classified coauthors). Inspect the first 200 ranked VU candidates; show at most 20 with an explicit pair of different-field coauthors who have no joint sampled byline, including consortium works. Evidence links each coauthor to the connector. This is local cross-field brokerage, not global betweenness, causality or proof the disciplines are disconnected.",
      concentrations: "Count each publication once by its OpenAlex primary topic and primary field; share = distinct supporting publications / all sampled publications. Equal-year sampling weights years equally, not proportional to university output. Topic counts do not imply departments, rankings or research quality. Missing primary classifications remain unclassified.",
      trends: "Only equal, complete annual strata with at least 100 works/year and ten contiguous years support comparison. Compare the latest five sampled years with the preceding five. Count primary-topic publications / all sampled works in each window. Exploratory rising-share candidates require ≥10 later works, ≥0.5 percentage-point share gain, ≥2× earlier share (or zero earlier), and presence in ≥3 later years. Rank by share gain, later count, then topic ID. These are descriptive, selected sample shifts with no significance test, multiple-testing correction, institutional growth inference or forecast.",
      international: "A publication is international here if any resolved byline institution has a non-US country code; count each work once in the union. Each country's count is distinct works containing that country, divided by all sampled works, so country shares overlap. Missing countries remain unresolved; coordinates are not inferred. This is shared byline evidence, not agreements, travel or researcher nationality.",
      mentors: "Potential research leads only: VU-byline identity, classified field, no reported ORCID conflict, at least two direct-VU sampled publications, including one in the last three sampled calendar years. Interest keywords must all occur within one source topic name; evidence is restricted to this person's direct-VU papers containing a matching topic. Rank by matching sampled-work count, latest VU byline date, then ID. Field filter uses dominant sampled field. Default unfiltered order is sampled-work count, not mentoring quality. Neither current appointment, undergraduate supervision, availability nor willingness is verified. Read the papers, verify an official lab/department page and ask about undergraduate roles.",
    }, connections: shortlist(connections), similar: shortlist(similar), connectors, concentrations, trends,
    international: { count: internationalIds.size, share: internationalIds.size / atlas.papers.length, papers: [...internationalIds].sort(), countries }, mentors: mentors() };
  return { overview, mentors };
}

export function risingTopics(atlas: Atlas): Intelligence["trends"] {
  const years = Object.keys(atlas.coverage.sampling?.years ?? {}).map(Number).sort((a, b) => a - b), recent = years.slice(-10);
  const base = { supported: false, reason: "This snapshot lacks ten contiguous, complete, equally sampled years (at least 100 works/year). No emerging-topic comparison is supported.", earlierYears: [] as number[], laterYears: [] as number[], earlierTotal: 0, laterTotal: 0, topics: [] as Intelligence["trends"]["topics"] };
  if (atlas.coverage.sampling?.strategy !== "year-stratified-seeded" || recent.length !== 10 || recent.some((y, i) => y !== recent[0] + i || atlas.coverage.sampling!.years[String(y)] < 100)) return base;
  const allocations = recent.map(y => atlas.coverage.sampling!.years[String(y)]);
  if (new Set(allocations).size !== 1 || recent.some(y => atlas.papers.filter(p => Number(p.date.slice(0, 4)) === y).length !== allocations[0])) return base;
  const earlierYears = recent.slice(0, 5), laterYears = recent.slice(5);
  const early = atlas.papers.filter(p => earlierYears.includes(Number(p.date.slice(0, 4)))), late = atlas.papers.filter(p => laterYears.includes(Number(p.date.slice(0, 4))));
  const byTopic = (rows: typeof early) => { const map = new Map<string, typeof early>(); for (const p of rows) if (p.primaryTopic) { if (!map.has(p.primaryTopic)) map.set(p.primaryTopic, []); map.get(p.primaryTopic)!.push(p); } return map; };
  const e = byTopic(early), l = byTopic(late);
  const topics = [...l].flatMap(([id, papers]) => {
    const before = e.get(id) ?? [], earlierShare = before.length / early.length, laterShare = papers.length / late.length, gain = laterShare - earlierShare;
    const years = new Set(papers.map(p => p.date.slice(0, 4))).size;
    if (papers.length < 10 || gain < 0.005 || laterShare < 2 * earlierShare || years < 3) return [];
    return [{ id, name: atlas.topics[id], field: papers[0].field, earlier: before.length, later: papers.length, earlierShare, laterShare, gain,
      ratio: earlierShare ? laterShare / earlierShare : null, years, evidenceEarlier: before.map(p => p.id), evidenceLater: papers.map(p => p.id) }];
  }).sort((a, b) => b.gain - a.gain || b.later - a.later || a.id.localeCompare(b.id)).slice(0, 20);
  return { supported: true, reason: "Exploratory changes in primary-topic share within equal-year samples; not institutional output or statistically established emergence.", earlierYears, laterYears, earlierTotal: early.length, laterTotal: late.length, topics };
}
