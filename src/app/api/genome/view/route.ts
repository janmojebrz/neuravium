import { SNAPSHOT } from "@/lib/genome/active";
import { loadCorpus } from "@/lib/genome/corpus";
import { loadGenome } from "@/lib/genome/data";
import { networkView } from "@/lib/genome/projections";
import type { Filters } from "@/lib/genome/types";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams, affiliation = q.get("affiliation") ?? "all";
  if (!["all", "vu", "vumc", "external", "unknown"].includes(affiliation)) return Response.json({ error: "Invalid affiliation" }, { status: 400 });
  const data = await loadGenome(), group = q.get("group") ?? "all";
  if (group !== "all" && !data.groups.some(g => g.id === group)) return Response.json({ error: "Unknown field" }, { status: 400 });
  const filters: Filters = { group, affiliation: affiliation as Filters["affiliation"], minWorks: Math.max(1, Math.min(10000, Number(q.get("minWorks")) || 1)), limit: Number(q.get("limit")) || 240, focus: q.get("focus") };
  return Response.json(SNAPSHOT.startsWith("corpus-") ? (await loadCorpus()).view(filters) : networkView(data, filters), { headers: { "Cache-Control": "no-store" } });
}
