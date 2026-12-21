import { EXPANSION_SNAPSHOT as SNAPSHOT } from "../src/lib/genome/active.ts";
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {loadGenome, PILOT_SNAPSHOT} from '../src/lib/genome/data.ts';
import {loadAtlas} from '../src/lib/observatory/data.ts';
import {loadIntelligence} from '../src/lib/intelligence/data.ts';
import {risingTopics} from '../src/lib/intelligence/model.ts';
import {networkView} from '../src/lib/genome/projections.ts';
import {searchResearchers} from '../src/lib/genome/graph.ts';
const data=await loadGenome(SNAPSHOT), atlas=await loadAtlas(SNAPSHOT), engine=await loadIntelligence(SNAPSHOT), report=engine.overview;
const people=new Map(data.researchers.map(r=>[r.id,r])), papers=new Map(data.publications.map(p=>[p.id,p]));
const root=`data/processed/${SNAPSHOT}`, manifest=JSON.parse(await readFile(`${root}/manifest.json`,'utf8'));
async function table(name){const file=manifest.file_sha256[name+'.json']?name+'.json':name+'.json.gz';const bytes=await readFile(`${root}/${file}`);return JSON.parse((file.endsWith('.gz')?gunzipSync(bytes):bytes).toString());}
const quality=await table('quality'),flagged=new Set(Object.values(quality.orcid_conflicts).flat().map(id=>id.split('/').at(-1)));

test('intelligence covers the complete indexed population rather than the 800-person display window',()=>{
 assert.equal(report.scope.indexed,79489);assert.equal(report.scope.renderCap,800);
 const view=networkView(data,{group:'all',affiliation:'all',minWorks:1,limit:800,focus:null});const ids=new Set(view.data.researchers.map(r=>r.id));
 const outside=data.researchers.find(r=>!ids.has(r.id));assert.ok(outside);assert.equal(searchResearchers(data.researchers,outside.id)[0].id,outside.id);
 assert.equal(report.scope.identityFlagged,flagged.size);assert.ok(Buffer.byteLength(JSON.stringify(report))<1_000_000);
});

test('suggestions have distinct identities, weighted shared-topic evidence and no joint sampled byline',()=>{
 const eligible=data.researchers.filter(r=>r.affiliation==='vu'&&r.group!=='unclassified'&&!flagged.has(r.id));
 const sets=new Map(eligible.map(r=>[r.id,new Set(r.publications.flatMap(id=>papers.get(id).topics))])),freq=new Map();
 for(const set of sets.values())for(const t of set)freq.set(t,(freq.get(t)??0)+1);
 const weight=t=>1+Math.log((eligible.length+1)/(freq.get(t)+1));
 for(const mode of ['connections','similar']){const seen=new Map();assert.ok(report[mode].length>0&&report[mode].length<=20);
 for(const s of report[mode]){const a=people.get(s.a.id),b=people.get(s.b.id);assert.notEqual(a.id,b.id);assert.ok(!flagged.has(a.id)&&!flagged.has(b.id));assert.ok(!a.orcids.some(id=>b.orcids.includes(id)));assert.ok(!a.publications.some(id=>b.publications.includes(id)),'includes consortium publications omitted from pairwise graph');
 if(mode==='connections')assert.notEqual(a.group,b.group);
 assert.ok(s.shared.length>=2);assert.ok(s.shared.some(t=>freq.get(t)>=2&&freq.get(t)<=75));
 const ta=sets.get(a.id),tb=sets.get(b.id),intersection=[...ta].filter(t=>tb.has(t));assert.deepEqual([...s.shared].sort(),intersection.sort());
 const expected=intersection.reduce((n,t)=>n+weight(t),0)/[...new Set([...ta,...tb])].reduce((n,t)=>n+weight(t),0);assert.ok(Math.abs(s.score-expected)<1e-12);
 for(const [r,ids]of [[a,s.evidenceA],[b,s.evidenceB]]){assert.ok(ids.length>=2);for(const id of ids){assert.ok(r.publications.includes(id));assert.ok(papers.get(id).topics.some(t=>s.shared.includes(t)));}}
 for(const id of [a.id,b.id])seen.set(id,(seen.get(id)??0)+1);
 }assert.ok([...seen.values()].every(n=>n<=2));}
});

test('connector witnesses link to a real central researcher but not to each other in any sampled byline',()=>{
 assert.ok(report.connectors.length>0&&report.connectors.length<=20);
 for(const row of report.connectors){const r=people.get(row.person.id),a=people.get(row.a.id),b=people.get(row.b.id);assert.equal(r.affiliation,'vu');assert.ok(!flagged.has(r.id)&&!flagged.has(a.id)&&!flagged.has(b.id));assert.notEqual(a.group,b.group);assert.ok(!a.publications.some(id=>b.publications.includes(id)));
 const adjacent=data.links.filter(e=>e.source===r.id||e.target===r.id).map(e=>people.get(e.source===r.id?e.target:e.source)).filter(p=>p.group!=='unclassified'&&!flagged.has(p.id));
 const counts=new Map();for(const p of adjacent)counts.set(p.group,(counts.get(p.group)??0)+1);assert.equal(row.degree,adjacent.length);assert.deepEqual(row.fields.map(f=>[f.id,f.count]).sort(),[...counts].sort());
 const balance=1-[...counts.values()].reduce((s,n)=>s+(n/adjacent.length)**2,0);assert.ok(Math.abs(row.balance-balance)<1e-12);assert.ok(Math.abs(row.score-balance*Math.log1p(row.degree))<1e-12);
 for(const [coauthor,ids]of [[a,row.evidenceA],[b,row.evidenceB]])for(const id of ids){assert.ok(papers.get(id).researchers.includes(r.id));assert.ok(papers.get(id).researchers.includes(coauthor.id));assert.ok(!papers.get(id).pairwiseOmitted);}
 }
});

test('concentrations use exact primary classifications and a disclosed full-sample denominator',()=>{
 assert.equal(report.concentrations.fields.reduce((s,r)=>s+r.count,0),data.publications.length);
 for(const mode of ['fields','topics'])for(const row of report.concentrations[mode]){const expected=atlas.papers.filter(p=>mode==='fields'?p.field===row.id:p.primaryTopic===row.id).map(p=>p.id).sort();assert.deepEqual([...row.papers].sort(),expected);assert.equal(row.count,expected.length);assert.equal(row.share,row.count/data.publications.length);}
});

test('historical signals require balanced coverage and preserve exact primary-topic evidence in both windows',async()=>{
 const t=report.trends;assert.equal(t.supported,true);assert.deepEqual(t.earlierYears,[2016,2017,2018,2019,2020]);assert.deepEqual(t.laterYears,[2021,2022,2023,2024,2025]);assert.equal(t.earlierTotal,3125);assert.equal(t.laterTotal,3125);
 for(const row of t.topics){const early=atlas.papers.filter(p=>p.primaryTopic===row.id&&t.earlierYears.includes(Number(p.date.slice(0,4))));const late=atlas.papers.filter(p=>p.primaryTopic===row.id&&t.laterYears.includes(Number(p.date.slice(0,4))));assert.deepEqual(row.evidenceEarlier,early.map(p=>p.id));assert.deepEqual(row.evidenceLater,late.map(p=>p.id));assert.equal(row.earlier,early.length);assert.equal(row.later,late.length);assert.ok(row.later>=10&&row.gain>=.005&&row.years>=3);assert.ok(row.laterShare>=2*row.earlierShare);assert.equal(row.gain,late.length/t.laterTotal-early.length/t.earlierTotal);}
 assert.equal(risingTopics(await loadAtlas(PILOT_SNAPSHOT)).supported,false);
 const broken={...atlas,coverage:{...atlas.coverage,sampling:{...atlas.coverage.sampling,years:{...atlas.coverage.sampling.years,2025:624}}}};
 assert.equal(risingTopics(broken).supported,false);
});

test('international counts are distinct unions with overlapping country shares and no fabricated coordinates',()=>{
 const countries=atlas.geography.countries.filter(c=>c.code!=='US'),ids=new Set(countries.flatMap(c=>c.papers));assert.equal(report.international.count,ids.size);assert.equal(report.international.share,ids.size/data.publications.length);assert.deepEqual(report.international.papers,[...ids].sort());
 assert.equal(report.international.countries.length,countries.length);for(const row of report.international.countries){const c=countries.find(c=>c.code===row.code);assert.equal(row.count,new Set(c.papers).size);assert.equal(row.share,c.count/data.publications.length);assert.deepEqual(row.papers,c.papers);}
 assert.ok(countries.reduce((n,c)=>n+c.count,0)>ids.size,'overlap is retained rather than an invalid 100% partition');
});

test('mentor matches retain direct VU authorship evidence, recent support and explicit source-topic matching',async()=>{
 const source=await table('publications');const vu=new Map();for(const p of source)for(const a of p.authorships)if(a.researcher_id&&a.institution_ids.includes('https://openalex.org/I200719446')){const id=a.researcher_id.split('/').at(-1);if(!vu.has(id))vu.set(id,new Set());vu.get(id).add(p.id.split('/').at(-1));}
 for(const query of ['', 'cancer', 'machine learning']){const result=engine.mentors(query);assert.ok(result.total>=result.results.length);assert.ok(result.results.length<=20);for(const m of result.results){assert.ok(!flagged.has(m.person.id));assert.ok(vu.get(m.person.id).size>=2);assert.equal(m.vuWorks,vu.get(m.person.id).size);assert.ok([...vu.get(m.person.id)].some(id=>papers.get(id).date>=result.from));assert.equal(m.latestVu,[...vu.get(m.person.id)].map(id=>papers.get(id).date).sort().at(-1));assert.equal(m.matchedWorks,m.papers.length);for(const id of m.papers){assert.ok(vu.get(m.person.id).has(id),'union-of-affiliations is insufficient');if(query)assert.ok(papers.get(id).topics.some(t=>query.split(' ').every(word=>data.topics[t].name.toLowerCase().includes(word))));}}}
 assert.equal(engine.mentors('no-such-source-topic-8675309').total,0);
 const field=data.groups.find(g=>g.name==='Computer Science').id;assert.ok(engine.mentors('',field).results.every(m=>m.person.field===field));
 assert.match(report.methods.mentors,/Neither current appointment/);
});
