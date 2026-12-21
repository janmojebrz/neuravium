import type { CorpusCoverage } from "../genome/types.ts";
export type AtlasPaper = { id: string; title: string | null; date: string; doi: string | null; citations: number | null; future?: boolean; type?:string; primaryTopic: string | null; field: string; topics: string[] };
export type AtlasPerson = { id: string; name: string; field: string; publications: number; affiliation: string };
export type Concentration = { id: string; name: string; count: number; x: number; y: number; radius: number };
export type AtlasField = { id: string; name: string; short: string; domain: string; color: string; count: number; researchers: number;
  x: number; y: number; radius: number; papers: string[]; people: AtlasPerson[]; topics: Concentration[] };
export type Collaboration = { a: string; b: string; count: number; papers: string[] };
export type GeoLocation = { id: string; name: string; country: string; latitude: number; longitude: number; precision: string; source: string; source_url: string; papers: string[]; count: number };
export type Suggestion = { a: AtlasPerson; b: AtlasPerson; score: number; shared: string[]; evidenceA: string[]; evidenceB: string[] };
export type Atlas = {
  snapshot: string; resolution?: "day" | "year"; fields: AtlasField[]; papers: AtlasPaper[]; collaborations: Collaboration[];
  topics: Record<string, string>; days: { date: string; counts: Record<string, number>; total: number }[];
  discovery: { suggestions: Suggestion[]; eligibleResearchers: number; candidateTopics: number; method: string };
  geography: { locations: GeoLocation[]; countries: { code: string; name: string; count: number; institutions: number; papers: string[] }[];
    attribution?: {name:string;url:string;terms:string}[]; institutionCount: number; internationalCount: number; unmapped: number; unknownCountry: number; verifiedOn: string };
  coverage: { publications: number; researchers: number; vu: number; from: string; to: string; retrieved: string; omitted: number; review: string; corpus?: CorpusCoverage; sampling?: { strategy: string; years: Record<string, number>; seed: number; available: number } };
};
