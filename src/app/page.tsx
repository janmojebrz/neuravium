import { Explorer } from "@/components/genome/explorer";
import { loadGenome } from "@/lib/genome/data";
export const dynamic='force-dynamic';

export default async function Home() {
  const { coverage } = await loadGenome();
  return <Explorer coverage={coverage}/>;
}
