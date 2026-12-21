import { SNAPSHOT } from "@/lib/genome/active";
import { loadCorpus } from "@/lib/genome/corpus";
import { loadGenome } from "@/lib/genome/data";
import { profileView } from "@/lib/genome/projections";
import { packGenome } from "@/lib/genome/transport";
export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^A\d+$/.test(id)) return Response.json({ error: "Invalid researcher ID" }, { status: 400 });
  const data = SNAPSHOT.startsWith("corpus-") ? (await loadCorpus()).profile(id) : profileView(await loadGenome(), id);
  return data ? Response.json(packGenome(data), { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "Researcher not found" }, { status: 404 });
}
