export type Group = { id: string; name: string; color: string; count: number };
export type Researcher = {
  id: string; name: string; names: string[]; affiliation: "vu" | "vumc" | "external" | "unknown";
  group: string; publications: string[]; institutions: string[]; orcids: string[];
  connections: number; strength: number;
  identityReview?: "unverified" | "reported-orcid-conflict";
};
export type Publication = {
  id: string; title: string | null; date: string; doi: string | null; citations: number | null;
  topics: string[]; researchers: string[]; pairwiseOmitted: boolean; future?: boolean; type?: string;
};
export type Edge = { source: string; target: string; weight: number; publications: string[] };
export type GenomeData = {
  snapshot: string;
  researchers: Researcher[]; publications: Publication[]; links: Edge[]; groups: Group[];
  topics: Record<string, { name: string; field: string | null }>;
  institutions: Record<string, string>;
  coverage: {
    publications: number; researchers: number; vu: number; vumc: number; external: number; unknown: number;
    links: number; institutions: number; topics: number; omitted: number; unresolved: number;
    from: string; to: string; retrieved: string; manualReview: string;
    corpus?: CorpusCoverage;
    sampling?: { strategy: string; years: Record<string, number>; seed: number; available: number };
  };
};
export type Filters = { group: string; affiliation: "all" | "vu" | "vumc" | "external" | "unknown"; minWorks: number; limit: number; focus: string | null };
export type Graph = { nodes: Researcher[]; links: Edge[]; eligible: number; totalLinks: number };

export type CorpusCoverage = {accepted:number;eligible:number;quarantined:number;future:number;asOf:string;evidenceRows:number;harvested:number;source:string;futurePublications: {id:string;title:string|null;date:string;doi:string|null}[]};
