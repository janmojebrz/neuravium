import { Observatory } from "@/components/observatory/observatory";
import { loadAtlas } from "@/lib/observatory/data";

export const metadata = { title: "Neuravium | Research evidence atlas" };
export const dynamic='force-dynamic';
export default async function AtlasPage() {
  return <Observatory data={await loadAtlas()}/>;
}
