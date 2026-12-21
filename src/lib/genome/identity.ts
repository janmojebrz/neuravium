import type { Researcher } from './types.ts';

// Explicit public-field boundary: raw provider fields must never leak through a spread.
export function publicResearcher(r: Researcher, reportedConflict = false): Researcher {
  return { id:r.id, name:r.name, names:r.names, affiliation:r.affiliation, group:r.group,
    publications:r.publications, institutions:r.institutions, orcids:r.orcids,
    connections:r.connections, strength:r.strength,
    identityReview:reportedConflict ? 'reported-orcid-conflict' : 'unverified' };
}

// This detects an ambiguity for disclosure, never an identity merge or a finding.
export function samePrintedName(a:string,b:string) {
  const normalize=(name:string)=>name.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu,'');
  return !!normalize(a) && normalize(a)===normalize(b);
}
