import type { Filters, GenomeData, Graph, Researcher } from "./types.ts";

export const DEFAULT_LIMIT = 240;
export const MAX_NODES = 800;
export const MAX_LINKS = 2400;

const normalizeName = (name: string) => name.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase();
const names = new WeakMap<Researcher[], { researcher: Researcher; aliases: string[] }[]>();
const rank = (a: Researcher, b: Researcher) => Number(b.affiliation === "vu") - Number(a.affiliation === "vu")
  || b.strength - a.strength || b.connections - a.connections
  || b.publications.length - a.publications.length || a.id.localeCompare(b.id);
type Index = { byId: Map<string, Researcher>; ordered: Researcher[]; adjacent: Map<string, GenomeData["links"]> };
const indexes = new WeakMap<GenomeData, Index>();
export function graphIndex(data: GenomeData): Index {
  let value = indexes.get(data);
  if (value) return value;
  const byId = new Map(data.researchers.map(r => [r.id, r]));
  const adjacent = new Map<string, GenomeData["links"]>();
  for (const edge of data.links) for (const id of [edge.source, edge.target]) {
    if (!adjacent.has(id)) adjacent.set(id, []);
    adjacent.get(id)!.push(edge);
  }
  value = { byId, adjacent, ordered: [...data.researchers].sort(rank) }; indexes.set(data, value); return value;
}

export function searchResearchers(researchers: Researcher[], query: string, limit = 20) {
  const key = normalizeName(query.trim());
  if (!key) return [];
  if (!names.has(researchers)) names.set(researchers, researchers.map(researcher => ({ researcher, aliases: researcher.names.map(normalizeName) })));
  const matches = names.get(researchers)!.filter(r => r.researcher.id.toLowerCase() === key || r.researcher.orcids.some(id => id.toLowerCase().includes(key)) || r.aliases.some(name => name.includes(key))).map(r => r.researcher);
  return matches.sort((a, b) => Number(b.affiliation === "vu") - Number(a.affiliation === "vu")
    || b.publications.length - a.publications.length || a.name.localeCompare(b.name)).slice(0, limit);
}

export function selectGraph(data: GenomeData, filters: Filters): Graph {
  const index = graphIndex(data);
  const candidates = index.ordered.filter(r => (filters.group === "all" || r.group === filters.group)
    && (filters.affiliation === "all" || r.affiliation === filters.affiliation)
    && r.publications.length >= filters.minWorks);
  const allowed = new Set(candidates.map(r => r.id));
  const byId = new Map(candidates.map(r => [r.id, r]));
  const ordered = candidates;
  const limit = Number.isFinite(filters.limit) ? Math.min(MAX_NODES, Math.max(1, Math.floor(filters.limit))) : DEFAULT_LIMIT;
  const picked = new Set<string>();
  // Selected researcher and strongest observed collaborators take priority, never bypass filters.
  if (filters.focus && allowed.has(filters.focus)) {
    picked.add(filters.focus);
    const neighbors = [...(index.adjacent.get(filters.focus) ?? [])]
      .sort((a, b) => b.weight - a.weight || a.source.localeCompare(b.source) || a.target.localeCompare(b.target));
    for (const e of neighbors) {
      const other = e.source === filters.focus ? e.target : e.source;
      if (allowed.has(other) && picked.size < limit) picked.add(other);
    }
  }
  // Favor evidence-connected neighborhoods instead of filling the scene with consortium isolates.
  for (const r of ordered) {
    if (picked.size >= limit) break;
    picked.add(r.id);
    // Reserve room for other VU hubs, with up to 3 immediate partners per seed.
    const neighbors = (index.adjacent.get(r.id) || []).map(e => e.source === r.id ? e.target : e.source).filter(id => allowed.has(id)).map(id => byId.get(id)!).sort(rank);
    for (const neighbor of neighbors.slice(0, 3)) {
      if (picked.size < limit) picked.add(neighbor.id);
    }
  }
  const edges = [...new Set([...picked].flatMap(id => index.adjacent.get(id) ?? []))].filter(e => picked.has(e.source) && picked.has(e.target))
    .sort((a, b) => b.weight - a.weight || a.source.localeCompare(b.source) || a.target.localeCompare(b.target));
  return { nodes: [...picked].map(id => byId.get(id)!), links: edges.slice(0, MAX_LINKS),
    eligible: candidates.length, totalLinks: edges.length };
}
