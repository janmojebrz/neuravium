import type { GenomeData } from "./types.ts";

// Compact repeated edge keys on the wire; graph/profile code uses named fields.
export type GenomeTransport = Omit<GenomeData, "links"> & {
  links: [source: string, target: string, weight: number, publications: string[]][];
};
export function packGenome(data: GenomeData): GenomeTransport {
  return { ...data, links: data.links.map(e => [e.source, e.target, e.weight, e.publications]) };
}
export function unpackGenome(data: GenomeTransport): GenomeData {
  return { ...data, links: data.links.map(([source, target, weight, publications]) => ({ source, target, weight, publications })) };
}
