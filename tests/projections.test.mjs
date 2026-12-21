import assert from 'node:assert/strict';
import test from 'node:test';
import { loadGenome, PILOT_SNAPSHOT } from '../src/lib/genome/data.ts';
import { networkView, profileView } from '../src/lib/genome/projections.ts';
import { searchResearchers } from '../src/lib/genome/graph.ts';

const data = await loadGenome(PILOT_SNAPSHOT);
test('server network projections are bounded while retaining global coverage and real edge evidence', () => {
  const view = networkView(data, { group:'all', affiliation:'all', minWorks:1, limit:80000, focus:null });
  assert.equal(view.data.researchers.length,800);
  assert.ok(view.data.links.length<=2400);
  assert.deepEqual(view.data.coverage,data.coverage);
  assert.equal(view.data.publications.length,0);
  const source = new Map(data.links.map(e=>[`${e.source}:${e.target}`,e]));
  for(const [a,b,weight,papers]of view.data.links){assert.equal(weight,source.get(`${a}:${b}`).weight);assert.deepEqual(papers,source.get(`${a}:${b}`).publications);}
});
test('researchers outside a render window remain globally searchable with complete profile evidence',()=>{
  const view=networkView(data,{group:'all',affiliation:'all',minWorks:1,limit:80,focus:null});
  const visible=new Set(view.data.researchers.map(r=>r.id));
  const outside=data.researchers.find(r=>!visible.has(r.id)&&r.names.length&&searchResearchers(data.researchers,r.name,100).some(p=>p.id===r.id));
  assert.ok(outside);
  const profile=profileView(data,outside.id);
  assert.deepEqual(profile.publications.map(p=>p.id).sort(),[...outside.publications].sort());
  assert.deepEqual(profile.links,data.links.filter(e=>e.source===outside.id||e.target===outside.id));
  assert.ok(profile.links.every(e=>profile.researchers.some(r=>r.id===e.source)&&profile.researchers.some(r=>r.id===e.target)));
  assert.equal(profileView(data,'A0'),null);
});
