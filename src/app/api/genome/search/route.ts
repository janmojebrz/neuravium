import { SNAPSHOT } from "@/lib/genome/active";
import { loadCorpus } from "@/lib/genome/corpus";
import { loadGenome } from "@/lib/genome/data";
import { searchResearchers } from "@/lib/genome/graph";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 128);
  return Response.json({ researchers: SNAPSHOT.startsWith("corpus-") ? (await loadCorpus()).search(query) : searchResearchers((await loadGenome()).researchers, query, 10) }, { headers: { "Cache-Control": "no-store" } });
}
