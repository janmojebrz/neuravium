import assert from 'node:assert/strict';
import test from 'node:test';
import {loadCorpus} from '../src/lib/genome/corpus.ts';
// Exact-count regression fixture stays pinned when later update candidates are prepared.
const snapshot='corpus-20261205T094654591091Z';
const c=snapshot?await loadCorpus(snapshot):null;
const opts={skip:!c};
const row=(sql,...args)=>c.db.prepare(sql).get(...args);
test('corpus coverage reconciles accepted, future, quarantine and distinct edge evidence',opts,()=>{
 assert.equal(c.coverage.publications,173175);assert.equal(c.coverage.researchers,423302);
 assert.equal(c.coverage.corpus.eligible,173174);assert.equal(c.coverage.corpus.quarantined,92);assert.equal(c.coverage.corpus.future,1);
 assert.equal(c.coverage.links,4380630);assert.equal(Number(row('SELECT sum(weight) n FROM links').n),8122377);
 assert.equal(c.atlas.fields.reduce((n,f)=>n+f.count,0),173174);
 assert.equal(c.atlas.days.reduce((n,d)=>n+d.total,0),173174);
 assert.equal(c.atlas.days.at(-1).date,'2026-01-01');assert.deepEqual(c.atlas.papers,[]);
 assert.equal(c.atlas.fields.find(f=>f.name==='Biochemistry, Genetics and Molecular Biology').short,'Molecular biology');
});
test('indexed global names/IDs/ORCIDs remain searchable outside bounded display',opts,()=>{
 const v=c.view({group:'all',affiliation:'all',minWorks:1,limit:800,focus:null});
 assert.equal(v.data.researchers.length,800);assert.equal(v.data.links.length,2400);
 const ids=new Set(v.data.researchers.map(r=>r.id));const outside=c.search('A5000001455')[0];assert.ok(outside&&!ids.has(outside.id));
 assert.ok(c.search('Xiongwen Chen').some(r=>r.id===outside.id));
 const orcid=c.db.prepare('SELECT orcid,id FROM orcids LIMIT 1').get();assert.ok(c.search(orcid.orcid).some(r=>r.id===orcid.id));
 assert.equal(c.search('zzzzzzzznosuchauthor').length,0);
 assert.ok(Buffer.byteLength(JSON.stringify(v))<8_000_000);
});
test('full database filters and focus preserve VU/VUMC distinction and real edge endpoints',opts,()=>{
 for(const affiliation of ['vu','vumc','external','unknown']){
 const v=c.view({group:'all',affiliation,minWorks:1,limit:80,focus:null});
 assert.ok(v.data.researchers.every(r=>r.affiliation===affiliation));const ids=new Set(v.data.researchers.map(r=>r.id));
 for(const [a,b,n]of v.data.links){assert.ok(ids.has(a)&&ids.has(b));assert.equal(row('SELECT weight FROM links WHERE a=? AND b=?',a,b).weight,n);}
 }
 const focus='A5000001455',v=c.view({group:'all',affiliation:'all',minWorks:1,limit:80,focus});assert.ok(v.data.researchers.some(r=>r.id===focus));
});
test('complete profile evidence and future metadata are retained without backdating',opts,()=>{
 const p=c.profile('A5049560380');assert.ok(p);assert.equal(p.publications.length,row('SELECT count(*) n FROM bylines WHERE person=?','A5049560380').n);
 const future=p.publications.find(p=>p.id==='W7238849658');assert.equal(future.date,'2027-02-02');assert.equal(future.future,true);
 const evidence=c.evidence({kind:'ids',ids:[future.id]});assert.equal(evidence.papers[0].future,true);
 assert.equal(c.evidence({kind:'date',year:'2027'}).total,0);
 assert.equal(c.evidence({kind:"ids",ids:["W2418619119"]}).total,0);
});
test('paginated analytical evidence has exact denominators and no repeated page rows',opts,()=>{
 const f=c.atlas.fields[0];const a=c.evidence({kind:'field',id:f.id,limit:3}),b=c.evidence({kind:'field',id:f.id,offset:3,limit:3});assert.equal(a.total,f.count);assert.equal(a.papers.length,3);assert.ok(b.papers.every(p=>!a.papers.some(q=>q.id===p.id)));
 const country=c.intelligence.international.countries[0];assert.equal(c.evidence({kind:'country',id:country.code,limit:0}).total,country.count);
 assert.equal(c.evidence({kind:'international',limit:0}).total,c.intelligence.international.count);
 for(const pair of c.atlas.collaborations.slice(0,5))assert.equal(c.evidence({kind:'collaboration',id:pair.a,other:pair.b,within:'true',limit:0}).total,pair.count);
 assert.ok(c.atlas.geography.locations.every(l=>l.source_url.startsWith('https://')));
});
test('recalculated full-corpus recommendations have supporting papers and no observed joint byline',opts,()=>{
 const x=c.intelligence;assert.equal(x.scope.indexed,423302);assert.equal(x.connections.length,20);assert.equal(x.connectors.length,20);
 for(const s of [...x.connections,...x.similar]){
  assert.ok(s.shared.length>=2&&s.evidenceA.length>=2&&s.evidenceB.length>=2);
  assert.equal(row('SELECT count(*) n FROM bylines a JOIN bylines b ON b.work=a.work WHERE a.person=? AND b.person=?',s.a.id,s.b.id).n,0);
  assert.ok(!row('SELECT flagged FROM people WHERE id=?',s.a.id).flagged&&!row('SELECT flagged FROM people WHERE id=?',s.b.id).flagged);
  for(const [person,ids]of[[s.a,s.evidenceA],[s.b,s.evidenceB]])for(const id of ids)assert.ok(row('SELECT 1 n FROM bylines WHERE person=? AND work=?',person.id,id));
 }
 assert.equal(x.trends.earlierTotal,row('SELECT count(*) n FROM publications WHERE eligible=1 AND year BETWEEN 2016 AND 2020').n);
 assert.equal(x.trends.laterTotal,row('SELECT count(*) n FROM publications WHERE eligible=1 AND year BETWEEN 2021 AND 2025').n);
 assert.equal(x.trends.supported,true); // Zero candidates is a legitimate recalculated result.
});
test('mentor queries use current-window direct-VU source evidence and honest empty results',opts,()=>{
 for(const m of c.mentors('machine learning').results){assert.ok(m.latestVu>='2024-01-01');for(const id of m.papers)assert.equal(row('SELECT vu FROM bylines WHERE person=? AND work=?',m.person.id,id).vu,1);}
 assert.equal(c.mentors('zzzz-no-source-topic').total,0);
 assert.ok(c.mentors('', 'https://openalex.org/fields/17').results.every(m=>m.person.field==='https://openalex.org/fields/17'));
});
test('projection references and precomputed mentor evidence resolve to eligible direct-VU bylines',opts,()=>{
 assert.equal(row('SELECT count(*) n FROM links l LEFT JOIN people a ON a.id=l.a LEFT JOIN people b ON b.id=l.b WHERE a.id IS NULL OR b.id IS NULL').n,0);
 assert.equal(row('SELECT count(*) n FROM publications WHERE date> ? AND eligible=1',c.coverage.corpus.asOf).n,0);
 for(const q of ['cancer','machine learning','and']){
  const r=c.mentors(q);assert.ok(r.total>0&&r.results.length===20);
  for(const lead of r.results){assert.equal(lead.matchedWorks,lead.papers.length);for(const id of lead.papers)assert.ok(row('SELECT 1 n FROM bylines b JOIN publications p ON p.id=b.work WHERE b.person=? AND b.work=? AND b.vu=1 AND p.eligible=1',lead.person.id,id));}
 }
});
