import { SNAPSHOT } from "@/lib/genome/active";
import { loadCorpus } from "@/lib/genome/corpus";
import { packGenome } from "@/lib/genome/transport";
import { networkView, REMOTE_THRESHOLD } from "@/lib/genome/projections";
import { loadGenome } from "@/lib/genome/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (SNAPSHOT.startsWith("corpus-")) return Response.json({ ...(await loadCorpus()).view({group:"all",affiliation:"all",minWorks:1,limit:240,focus:null}).data, windowed:true },{headers:{'Cache-Control':'no-store'}});
    const data = await loadGenome();
    const payload = data.coverage.publications > REMOTE_THRESHOLD ? { ...networkView(data, { group: "all", affiliation: "all", minWorks: 1, limit: 240, focus: null }).data, windowed: true } : packGenome(data);
    return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "The research snapshot is unavailable or failed integrity checks." }, { status: 503 });
  }
}
