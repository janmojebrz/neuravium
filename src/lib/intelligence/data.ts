import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import { loadCorpus } from "../genome/corpus.ts";
import { loadGenome, SNAPSHOT } from "../genome/data.ts";
import { loadAtlas, loadVuBylines } from "../observatory/data.ts";
import { buildIntelligence, type Engine } from "./model.ts";

const cache = new Map<string, Promise<Engine>>();
export function loadIntelligence(snapshot = SNAPSHOT): Promise<Engine> {
  if (snapshot.startsWith("corpus-")) return loadCorpus(snapshot).then(c => c.engine());
  if (!cache.has(snapshot)) cache.set(snapshot, prepare(snapshot).catch(e => { cache.delete(snapshot); throw e; }));
  return cache.get(snapshot)!;
}
async function prepare(snapshot: string) {
  // loadGenome validates the basename before any source path is consumed.
  const data = await loadGenome(snapshot), root = path.join(process.cwd(), "data/processed", snapshot);
  const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
  const filename = manifest.file_sha256["quality.json"] ? "quality.json" : "quality.json.gz";
  const raw = await readFile(path.join(root, filename));
  if (createHash("sha256").update(raw).digest("hex") !== manifest.file_sha256[filename]) throw new Error("Intelligence source integrity failure");
  const quality = JSON.parse((filename.endsWith("gz") ? gunzipSync(raw) : raw).toString()) as { orcid_conflicts: Record<string, string[]> };
  const flagged = new Set(Object.values(quality.orcid_conflicts).flat().map(id => id.split("/").at(-1)!));
  const [atlas, bylines] = await Promise.all([loadAtlas(snapshot), loadVuBylines(snapshot)]);
  return buildIntelligence(data, atlas, bylines, flagged);
}
