import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { loadCorpus } from "../genome/corpus.ts";
import { loadGenome, SNAPSHOT } from "../genome/data.ts";
import { buildAtlas } from "./model.ts";
import type { Institution, Location, Topic, Work } from "./model.ts";
import type { Atlas } from "./types.ts";
type Prepared = { atlas: Atlas; vuBylines: Map<string, Set<string>> };
const cached = new Map<string, Promise<Prepared>>();
export function loadAtlas(snapshot = SNAPSHOT) {
  if (snapshot.startsWith("corpus-")) return loadCorpus(snapshot).then(c => c.atlas);
  return prepared(snapshot).then(value => value.atlas);
}
export function loadVuBylines(snapshot = SNAPSHOT) {
  return prepared(snapshot).then(value => value.vuBylines);
}
function prepared(snapshot: string) {
  if (!cached.has(snapshot)) cached.set(snapshot, prepare(snapshot).catch(error => { cached.delete(snapshot); throw error; }));
  return cached.get(snapshot)!;
}
async function prepare(snapshot: string): Promise<Prepared> {
  const data = await loadGenome(snapshot);
  const root = path.join(process.cwd(), "data/processed", snapshot);
  const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
  const read = async <T,>(file: string): Promise<T> => {
    const filename = file + (manifest.file_sha256[file + ".json"] ? ".json" : ".json.gz");
    const bytes = await readFile(path.join(root, filename));
    if (createHash("sha256").update(bytes).digest("hex") !== manifest.file_sha256[filename]) throw new Error("Snapshot integrity failure");
    return JSON.parse((filename.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString());
  };
  const [works, topics, institutions, reference] = await Promise.all([
    read<Work[]>("publications"), read<Topic[]>("topics"), read<Institution[]>("institutions"),
    readFile(path.join(process.cwd(), "data/reference/institution_locations.json"), "utf8").then(s => JSON.parse(s) as { verified_on: string; locations: Location[] }),
  ]);
  const vuBylines = new Map<string, Set<string>>();
  for (const work of works) for (const author of work.authorships) {
    if (!author.researcher_id || !author.institution_ids.includes("https://openalex.org/I200719446")) continue;
    const id = author.researcher_id.split("/").at(-1)!;
    if (!vuBylines.has(id)) vuBylines.set(id, new Set());
    vuBylines.get(id)!.add(work.id.split("/").at(-1)!);
  }
  return { atlas: buildAtlas(data, works, topics, institutions, reference.locations, reference.verified_on), vuBylines };
}
