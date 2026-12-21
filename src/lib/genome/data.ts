import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import type { GenomeData, Researcher } from "./types";

import { SNAPSHOT, validSnapshot } from "./active.ts";
export { SNAPSHOT, PILOT_SNAPSHOT } from "./active.ts";
import { publicResearcher } from "./identity.ts";
import { loadCorpus } from "./corpus.ts";
const VU = "https://openalex.org/I200719446";
const VUMC = "https://openalex.org/I901861585";
const shortId = (id: string) => id.split("/").at(-1)!;
type SourceResearcher = { id: string; display_names: string[]; publication_ids: string[]; institution_ids: string[]; orcids: string[] };
type SourceTopic = { id: string; display_name: string; field: { id: string; display_name: string } | null };
type SourceWork = { id: string; type?:string; title: string | null; publication_date: string; doi: string | null; cited_by_count: number | null;
  primary_topic_id: string | null; topics: { topic_id: string }[]; authorships: { researcher_id: string | null; institution_ids: string[] }[] };
type SourceEdge = { source: string; target: string; weight: number; publication_ids: string[] };

const cached = new Map<string, Promise<GenomeData>>();
export function loadGenome(snapshot = SNAPSHOT): Promise<GenomeData> {
  if (!validSnapshot(snapshot)) return Promise.reject(new Error("Invalid snapshot name"));
  if (snapshot.startsWith("corpus-")) return loadCorpus(snapshot).then(c => c.defaultGenome());
  if (!cached.has(snapshot)) cached.set(snapshot, buildGenome(snapshot).catch(error => { cached.delete(snapshot); throw error; }));
  return cached.get(snapshot)!;
}

async function buildGenome(snapshot: string): Promise<GenomeData> {
  const root = path.join(process.cwd(), "data", "processed", snapshot);
  const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
  if (manifest.schema_version !== "1.0.0" || !manifest.validation?.valid) throw new Error("Unvalidated research snapshot");
  // Verify immutable source files before exposing any data. No raw responses or keys reach the browser.
  const read = async <T,>(file: string): Promise<T> => {
    const filename = file + (manifest.file_sha256[file + ".json"] ? ".json" : ".json.gz");
    const buffer = await readFile(path.join(root, filename));
    if (createHash("sha256").update(buffer).digest("hex") !== manifest.file_sha256[filename]) {
      throw new Error("Research snapshot checksum mismatch");
    }
    return JSON.parse((filename.endsWith(".gz") ? gunzipSync(buffer) : buffer).toString("utf8")) as T;
  };
  const [sourceResearchers, works, sourceTopics, links, institutions, quality] = await Promise.all([
    read<SourceResearcher[]>("researchers"), read<SourceWork[]>("publications"), read<SourceTopic[]>("topics"),
    read<SourceEdge[]>("coauthorships"), read<{ id: string; display_name: string | null }[]>("institutions"),
    read<{ pairwise_omitted_publication_ids: string[]; counts: Record<string, number>; orcid_conflicts?: Record<string,string[]> }>("quality"),
  ]);
  const topics = new Map(sourceTopics.map(t => [t.id, t]));
  const worksById = new Map(works.map(w => [w.id, w]));
  const fieldNames = new Map<string, string>();
  const degrees = new Map<string, { count: number; weight: number }>();
  for (const e of links) for (const id of [e.source, e.target]) {
    const current = degrees.get(id) ?? { count: 0, weight: 0 };
    current.count++; current.weight += e.weight; degrees.set(id, current);
  }
  const groupCounts = new Map<string, number>();
  const flagged=new Set(Object.values(quality.orcid_conflicts??{}).flat().map(shortId));
  const researchers: Researcher[] = sourceResearchers.map(r => {
    const counts = new Map<string, number>();
    for (const wid of r.publication_ids) {
      const work = worksById.get(wid);
      const field = work?.primary_topic_id ? topics.get(work.primary_topic_id)?.field : null;
      if (field) { fieldNames.set(field.id, field.display_name); counts.set(field.id, (counts.get(field.id) ?? 0) + 1); }
    }
    const group = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "unclassified";
    groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
    return publicResearcher({ id: shortId(r.id), name: r.display_names[0] || "Unnamed researcher", names: r.display_names,
      affiliation: r.institution_ids.includes(VU) ? "vu" : r.institution_ids.includes(VUMC) ? "vumc" : r.institution_ids.length ? "external" : "unknown",
      group, publications: r.publication_ids.map(shortId), institutions: r.institution_ids.map(shortId), orcids: r.orcids,
      connections: degrees.get(r.id)?.count ?? 0, strength: degrees.get(r.id)?.weight ?? 0 },flagged.has(shortId(r.id)));
  });
  const groups = [...groupCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id, count], i) => ({
    id, name: fieldNames.get(id) ?? "Unclassified", count, color: id === "unclassified" ? "#7a8494" : `hsl(${Math.round((i * 137.508 + 36) % 360)}, 38%, 66%)`,
  }));
  const omitted = new Set(quality.pairwise_omitted_publication_ids);
  const dates = works.map(w => w.publication_date).sort();
  return { snapshot, researchers, groups,
    publications: works.map(w => ({ id: shortId(w.id), type:w.type, title: w.title, date: w.publication_date, doi: w.doi,
      citations: w.cited_by_count, topics: w.topics.map(t => shortId(t.topic_id)),
      researchers: [...new Set(w.authorships.flatMap(a => a.researcher_id ? [shortId(a.researcher_id)] : []))], pairwiseOmitted: omitted.has(w.id) })),
    links: links.map(e => ({ source: shortId(e.source), target: shortId(e.target), weight: e.weight, publications: e.publication_ids.map(shortId) })),
    topics: Object.fromEntries(sourceTopics.map(t => [shortId(t.id), { name: t.display_name, field: t.field?.display_name ?? null }])),
    institutions: Object.fromEntries(institutions.map(i => [shortId(i.id), i.display_name ?? "Unresolved institution name"])),
    coverage: { publications: works.length, researchers: researchers.length, links: links.length, institutions: institutions.length,
      topics: topics.size, vu: researchers.filter(r => r.affiliation === "vu").length,
      vumc: researchers.filter(r => r.affiliation === "vumc").length, external: researchers.filter(r => r.affiliation === "external").length,
      unknown: researchers.filter(r => r.affiliation === "unknown").length, omitted: omitted.size,
      unresolved: quality.counts.unresolved_authorships ?? 0, from: dates[0], to: dates.at(-1)!,
      retrieved: manifest.generated_at, manualReview: manifest.manual_review_status,
      sampling: manifest.sampling ? { strategy: manifest.sampling.strategy, years: manifest.sampling.actual_by_year, seed: manifest.sampling.seed, available: manifest.sampling.inventory.all_types_direct_count } : undefined },
  };
}
