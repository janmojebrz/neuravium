import { EXPANSION_SNAPSHOT as SNAPSHOT } from "../src/lib/genome/active.ts";
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { loadGenome } from '../src/lib/genome/data.ts';
import { networkView, profileView, REMOTE_THRESHOLD } from '../src/lib/genome/projections.ts';
import { searchResearchers } from '../src/lib/genome/graph.ts';

const expanded = SNAPSHOT.startsWith('expansion-');
test('active expansion contains exactly 10000 distinct real works in sixteen balanced years', {skip: !expanded}, async()=>{
  const data=await loadGenome(SNAPSHOT), years=new Map();
  assert.equal(data.coverage.publications,10000);
  assert.equal(new Set(data.publications.map(p=>p.id)).size,10000);
  for(const p of data.publications){const year=Number(p.date.slice(0,4));assert.ok(year>=2010&&year<=2025);years.set(year,(years.get(year)??0)+1);}
  assert.equal(years.size,16);assert.ok([...years.values()].every(n=>n===625));
  const manifest=JSON.parse(await readFile(`data/processed/${SNAPSHOT}/manifest.json`,'utf8'));
  assert.equal(manifest.sampling.strategy,'year-stratified-seeded');
  assert.equal(manifest.requested_publications,10000);
  assert.ok(manifest.sources.length>100);
  assert.ok(manifest.estimated_free_allowance_usd_this_run<=.02);
});
test('expanded browser projection stays bounded with searchable offscreen researchers and complete profile evidence',{skip:!expanded},async()=>{
  const data=await loadGenome(SNAPSHOT);assert.ok(data.coverage.publications>REMOTE_THRESHOLD);
  const start=performance.now(),view=networkView(data,{group:'all',affiliation:'all',minWorks:1,limit:240,focus:null});
  assert.equal(view.data.researchers.length,240);assert.ok(view.data.links.length<=2400);
  assert.ok(Buffer.byteLength(JSON.stringify(view))<1_500_000);
  const visible=new Set(view.data.researchers.map(r=>r.id));
  const outside=data.researchers.find(r=>!visible.has(r.id));
  assert.equal(searchResearchers(data.researchers,outside.id)[0].id,outside.id);
  const profile=profileView(data,outside.id);
  assert.deepEqual(profile.publications.map(p=>p.id).sort(),[...outside.publications].sort());
  console.log(JSON.stringify({snapshot:SNAPSHOT,researchers:data.researchers.length,links:data.links.length,viewBytes:Buffer.byteLength(JSON.stringify(view)),initialIndexedViewMs:performance.now()-start}));
});
