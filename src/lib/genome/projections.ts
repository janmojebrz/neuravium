import type { Filters, GenomeData } from "./types.ts";
import { graphIndex, selectGraph } from "./graph.ts";
import { packGenome, type GenomeTransport } from "./transport.ts";

export type ViewTransport = { data: GenomeTransport; eligible: number; totalLinks: number };
export const REMOTE_THRESHOLD = 2000;
export function networkView(data: GenomeData, filters: Filters): ViewTransport {
  const graph = selectGraph(data, filters);
  return { data: packGenome({ ...data, researchers: graph.nodes, links: graph.links, publications: [], topics: {}, institutions: {} }), eligible: graph.eligible, totalLinks: graph.totalLinks };
}

export function profileView(data: GenomeData, id: string): GenomeData | null {
  const index = graphIndex(data), person = index.byId.get(id);
  if (!person) return null;
  const links = index.adjacent.get(id) ?? [];
  const ids = new Set([id, ...links.flatMap(e => [e.source, e.target])]);
  const workIds = new Set(person.publications);
  const publications = data.publications.filter(p => workIds.has(p.id));
  const topics = new Set(publications.flatMap(p => p.topics));
  const researchers = [...ids].map(aid => index.byId.get(aid)!);
  const institutions = new Set(researchers.flatMap(r => r.institutions));
  return { ...data, researchers, publications, links,
    topics: Object.fromEntries([...topics].map(t => [t, data.topics[t]])),
    institutions: Object.fromEntries([...institutions].map(i => [i, data.institutions[i]])) };
}
