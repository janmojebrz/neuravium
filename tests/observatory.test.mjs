import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadAtlas } from "../src/lib/observatory/data.ts";
import { loadGenome, PILOT_SNAPSHOT as SNAPSHOT } from "../src/lib/genome/data.ts";
import { buildAtlas, densityAt, terrainHeight } from "../src/lib/observatory/model.ts";
const atlas = await loadAtlas(SNAPSHOT), genome = await loadGenome(SNAPSHOT);
const root = `data/processed/${SNAPSHOT}`;
const works = JSON.parse(await readFile(`${root}/publications.json`, "utf8"));
const sourceTopics = new Map(JSON.parse(await readFile(`${root}/topics.json`, "utf8")).map(t => [t.id,t]));
const short = id => id.split("/").at(-1);

test("primary-field regions partition the real works and terrain peaks preserve source-topic counts", () => {
  assert.equal(atlas.fields.length, 23);
  assert.equal(atlas.fields.reduce((n,f)=>n+f.count,0),500);
  const seen = new Set();
  for (const f of atlas.fields) {
    assert.equal(f.topics.reduce((n,t)=>n+t.count,0),f.count);
    for (const id of f.papers) { assert.ok(!seen.has(id));seen.add(id);const w=works.find(w=>short(w.id)===id);assert.equal(sourceTopics.get(w.primary_topic_id).field.id,f.id); }
    for (const t of f.topics) { assert.equal(works.filter(w=>w.primary_topic_id===`https://openalex.org/${t.id}`).length,t.count); assert.equal(t.name,sourceTopics.get(`https://openalex.org/${t.id}`).display_name); }
  }
  assert.equal(seen.size,500);
});

test("terrain intensity and elevation are finite, nonnegative, and monotonic in actual counts", () => {
  const f=atlas.fields[0], center=densityAt(f.x,f.y,atlas.fields);
  assert.ok(center>0); assert.ok(densityAt(10000,10000,atlas.fields)<center);
  assert.equal(terrainHeight(0),0);assert.ok(terrainHeight(10)>terrainHeight(2));
  assert.ok(Number.isFinite(terrainHeight(center)));
});

test("collaboration ribbons count unique actual shared bylines for every field pair", () => {
  const people=new Map(genome.researchers.map(r=>[r.id,r]));
  for(const pair of atlas.collaborations) {
    assert.equal(pair.count,new Set(pair.papers).size);
    for(const id of pair.papers) {
      const p=genome.publications.find(p=>p.id===id);
      const members=p.researchers.map(id=>people.get(id)).filter(Boolean);
      assert.ok(members.some(r=>r.group===pair.a));assert.ok(members.some(r=>r.group===pair.b));
      if(pair.a===pair.b)assert.ok(members.filter(r=>r.group===pair.a).length>=2);
    }
  }
  // Consortium evidence is retained in aggregate byline views, despite omitted network cliques.
  assert.ok(atlas.collaborations.some(c=>c.papers.some(id=>genome.publications.find(p=>p.id===id).pairwiseOmitted)));
});

test("geography uses sourced matching institution coordinates and exact unique publication evidence", async () => {
  const reference=JSON.parse(await readFile('data/reference/institution_locations.public-release.json','utf8'));
  assert.equal(atlas.geography.locations.length,reference.locations.length);
  assert.equal(atlas.geography.unmapped+atlas.geography.locations.length,1550);
  for(const l of atlas.geography.locations) {
    assert.ok(Math.abs(l.latitude)<=90&&Math.abs(l.longitude)<=180);assert.match(l.source_url,/^https:/);
    const expected=works.filter(w=>w.authorships.some(a=>a.institution_ids.includes(`https://openalex.org/${l.id}`))).map(w=>short(w.id)).sort();
    assert.deepEqual([...l.papers].sort(),expected);assert.equal(l.count,expected.length);
  }
  assert.equal(atlas.geography.countries.find(c=>c.code==='US').count,500);
});

test("daily evolution partitions only the observed 33-day window, including zero-count days", () => {
  assert.equal(atlas.days[0].date,'2026-11-01');assert.equal(atlas.days.at(-1).date,'2026-12-03');assert.equal(atlas.days.length,33);
  assert.equal(atlas.days.reduce((n,d)=>n+d.total,0),500);
  for(const d of atlas.days){assert.equal(d.total,atlas.papers.filter(p=>p.date===d.date).length);assert.equal(d.total,Object.values(d.counts).reduce((a,b)=>a+b,0));}
});

test("suggestions cross fields with shared source topics but no shared publication, even for consortium bylines", () => {
  assert.ok(atlas.discovery.suggestions.length>0);assert.ok(atlas.discovery.suggestions.length<=12);
  const people=new Map(genome.researchers.map(r=>[r.id,r])),papers=new Map(genome.publications.map(p=>[p.id,p]));
  const eligible=genome.researchers.filter(r=>r.affiliation==='vu'&&r.group!=='unclassified');
  const topicSets=new Map(eligible.map(r=>[r.id,new Set(r.publications.flatMap(id=>papers.get(id).topics))]));
  const weight=t=>1+Math.log((eligible.length+1)/([...topicSets.values()].filter(set=>set.has(t)).length+1));
  const occurrences=new Map();
  for(const s of atlas.discovery.suggestions){
    const a=people.get(s.a.id),b=people.get(s.b.id);assert.equal(a.affiliation,'vu');assert.equal(b.affiliation,'vu');assert.notEqual(a.group,b.group);
    assert.ok(!a.publications.some(id=>b.publications.includes(id)));assert.ok(s.shared.length>=2);assert.ok(s.score>0&&s.score<=1);
    for(const t of s.shared){assert.ok(a.publications.some(id=>papers.get(id).topics.includes(t)));assert.ok(b.publications.some(id=>papers.get(id).topics.includes(t)));}
    for(const [r,ids]of[[a,s.evidenceA],[b,s.evidenceB]])for(const id of ids){assert.ok(r.publications.includes(id));assert.ok(papers.get(id).topics.some(t=>s.shared.includes(t)));}
    const union=new Set([...topicSets.get(a.id),...topicSets.get(b.id)]);
    const expected=s.shared.reduce((n,t)=>n+weight(t),0)/[...union].reduce((n,t)=>n+weight(t),0);
    assert.ok(Math.abs(s.score-expected)<1e-12);
    for(const id of [a.id,b.id])occurrences.set(id,(occurrences.get(id)??0)+1);
  }
  assert.ok([...occurrences.values()].every(n=>n<=2));
});

test("overview stays bounded independently of the full researcher graph and is deterministic", async () => {
  assert.ok(Buffer.byteLength(JSON.stringify(atlas))<600000);
  assert.ok(atlas.fields.every(f=>f.people.length<=30));
  const institutions=JSON.parse(await readFile(`${root}/institutions.json`,'utf8'));
  const reference=JSON.parse(await readFile('data/reference/institution_locations.json','utf8'));
  assert.deepEqual(buildAtlas(genome,works,[...sourceTopics.values()],institutions,reference.locations,reference.verified_on),atlas);
  assert.equal(atlas.coverage.review,'pending');
});

test("coordinate references reject invalid positions and omit mismatched identities rather than guessing", async () => {
  const institutions=JSON.parse(await readFile(`${root}/institutions.json`,'utf8'));
  const reference=JSON.parse(await readFile('data/reference/institution_locations.json','utf8'));
  const location=reference.locations[0];
  const derive=locations=>buildAtlas(genome,works,[...sourceTopics.values()],institutions,locations,reference.verified_on);
  assert.throws(()=>derive([{...location,latitude:91}]),/Invalid reference coordinate/);
  assert.throws(()=>derive([{...location,source_url:'http://example.invalid'}]),/Invalid reference coordinate/);
  assert.equal(derive([{...location,name:'Mismatched reference identity'}]).geography.locations.length,0);
});
