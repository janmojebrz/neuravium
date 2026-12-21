import { loadAtlas } from "@/lib/observatory/data";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET() { return Response.json(await loadAtlas(),{headers:{'Cache-Control':'no-store'}}); }
