export type Freshness = {
 snapshot:string; lastSuccessfulUpdate:string; sourceCollectedAt:string; from:string; through:string;
 accepted:number; indexedResearchers:number; eligible:number; quarantined:number; future:number;
 mode:string; window?:{from:string;through:string}; updateState:string; attemptedAt:string|null;
 scheduleEnabled:false; limitations:string;
 reviewRequired?:boolean;
};
export type LatestQuery = {q:string;field:string;days:number;order:'newest'|'oldest';offset:number;limit:number};
export type LatestPaper = {
 id:string;title:string|null;date:string;field:string;discipline:string;type:string|null;doi:string|null;
 authors:{id:string;name:string;affiliation:string}[];authorCount:number;
 indexedAt:string|null;sourceUpdatedAt:string|null;firstObservedAt:string|null;verifiedAt:string|null;
};
export type LatestResult = {snapshot:string;query:LatestQuery;total:number;papers:LatestPaper[];freshness:Freshness};
