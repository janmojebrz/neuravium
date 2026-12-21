import { loadIntelligence } from "@/lib/intelligence/data";
import { loadGenome } from "@/lib/genome/data";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams, mode = q.get("mode") ?? "overview";
  if (!["overview", "mentors"].includes(mode)) return Response.json({ error: "Unknown intelligence mode" }, { status: 400 });
  const query = q.get("q") ?? "", field = q.get("field") ?? "all";
  if (query.length > 128) return Response.json({ error: "Use at most 128 characters" }, { status: 400 });
  if (field !== "all" && !(await loadGenome()).groups.some(g => g.id === field)) return Response.json({ error: "Unknown scientific field" }, { status: 400 });
  const engine = await loadIntelligence();
  return Response.json(mode === "mentors" ? engine.mentors(query, field) : engine.overview, { headers: { "Cache-Control": "no-store" } });
}
