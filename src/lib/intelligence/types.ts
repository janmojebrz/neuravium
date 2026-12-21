import type { AtlasPerson, Suggestion } from "../observatory/types.ts";

export type Connector = { person: AtlasPerson; score: number; balance: number; degree: number;
  fields: { id: string; count: number }[]; a: AtlasPerson; b: AtlasPerson; evidenceA: string[]; evidenceB: string[] };
export type ConcentrationInsight = { id: string; name: string; field: string; count: number; share: number; papers: string[] };
export type RisingTopic = { id: string; name: string; field: string; earlier: number; later: number; earlierShare: number; laterShare: number;
  gain: number; ratio: number | null; years: number; evidenceEarlier: string[]; evidenceLater: string[] };
export type Mentor = { person: AtlasPerson; latestVu: string; vuWorks: number; matchedWorks: number; matchedTopics: string[]; papers: string[] };
export type MentorResults = { total: number; query: string; field: string; from: string; results: Mentor[] };
export type Intelligence = {
  snapshot: string; version: string;
  scope: { indexed: number; vu: number; renderCap: number; identityFlagged: number; eligiblePeople: number; pairCandidates: number; topicSeeds: number; excludedBroadSeeds: number };
  methods: { pairs: string; connectors: string; concentrations: string; trends: string; international: string; mentors: string };
  connections: Suggestion[]; similar: Suggestion[]; connectors: Connector[];
  concentrations: { fields: ConcentrationInsight[]; topics: ConcentrationInsight[] };
  trends: { supported: boolean; reason: string; earlierYears: number[]; laterYears: number[]; earlierTotal: number; laterTotal: number; topics: RisingTopic[] };
  international: { count: number; share: number; papers: string[]; countries: { code: string; name: string; count: number; share: number; papers: string[] }[] };
  mentors: MentorResults;
};
