import { SNAPSHOT } from "../src/lib/genome/active.ts";
import { loadCorpus } from "../src/lib/genome/corpus.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import next from "next";
import { loadGenome } from "../src/lib/genome/data.ts";
const expected = (await loadGenome()).coverage;

const app = next({ dev: false, hostname: "127.0.0.1", port: 0 });
let server;
let baseUrl;

before(async () => {
  await app.prepare();
  server = createServer(app.getRequestHandler());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
  await app.close();
});

test("homepage serves the neural connectome and accurate dataset coverage status", async () => {
  const response = await fetch(baseUrl);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  const html = await response.text();
  assert.match(html, /<html lang="en"/);
  assert.match(html, /<title>Neuravium/);
  assert.match(html, /Research connectome/);
  assert.doesNotMatch(html, /The shape/);
  assert.match(html, /Color &amp; affiliation/);
  assert.match(html, expected.corpus ? /Indexed corpus/ : /Limited pilot/);
  assert.match(html, /Search researcher names/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /aria-label="Research views"/);
  for (const view of ['Collaboration atlas', 'Global footprint', 'Evolution', 'Discovery']) assert.ok(html.includes(view));
  assert.match(html, /Not affiliated with or endorsed by Vanderbilt University/);

  const stylesheet = html.match(/href="([^"]+\.css(?:\?[^"]*)?)"/);
  assert.ok(stylesheet, "homepage must reference a compiled stylesheet");
  const cssResponse = await fetch(new URL(stylesheet[1].replaceAll("&amp;", "&"), baseUrl));
  assert.equal(cssResponse.status, 200);
  assert.match(cssResponse.headers.get("content-type"), /text\/css/);
  assert.match(await cssResponse.text(), /tailwindcss/);
});

test("unknown routes return 404", async () => {
  const response = await fetch(`${baseUrl}/does-not-exist`);
  assert.equal(response.status, 404);
});

test("latest research renders through the server/client boundary and exposes bounded local endpoints",async()=>{
 if(!expected.corpus)return;
 const page=await fetch(`${baseUrl}/latest`);assert.equal(page.status,200);
 const html=await page.text();assert.match(html,/Latest research/);assert.match(html,/First indexed by OpenAlex/);assert.doesNotMatch(html,/Only plain objects/);
 const result=await(await fetch(`${baseUrl}/api/latest?q=epilepsy&limit=5`)).json();
 assert.equal(result.papers.length,5);assert.ok(result.papers.every(p=>p.date<=expected.corpus.asOf));
 assert.equal((await fetch(`${baseUrl}/api/latest?limit=500000`)).status,400);
 assert.equal((await fetch(`${baseUrl}/api/latest?field=invalid`)).status,400);
 const f=await(await fetch(`${baseUrl}/api/freshness`)).json();assert.equal(f.accepted,expected.publications);assert.equal(f.scheduleEnabled,false);
 assert.ok(!('sources'in f)&&!('api_key'in f));
});


test("public graph endpoint serves only the validated bounded projection", async () => {
  const response = await fetch(`${baseUrl}/api/genome`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.coverage.publications, expected.publications);
  assert.equal(data.coverage.researchers, expected.researchers);
  assert.equal(data.coverage.manualReview, "pending");
  assert.ok(Array.isArray(data.links[0]));
  assert.ok(!Object.hasOwn(data, "sources"));
  assert.ok(!Object.hasOwn(data, "api_key"));
});

test("windowed endpoints preserve global search and complete offscreen profile evidence", async () => {
  const response = await fetch(`${baseUrl}/api/genome/view?limit=100000`);
  assert.equal(response.status, 200);
  const view = await response.json();
  assert.ok(view.data.researchers.length <= 800);
  assert.ok(view.data.links.length <= 2400);
  assert.equal(view.data.coverage.publications, expected.publications);
  assert.deepEqual(view.data.publications, []);
  const visible = new Set(view.data.researchers.map(r => r.id));
  const corpus = SNAPSHOT.startsWith("corpus-") ? await loadCorpus() : null;
  const outside = corpus ? corpus.search("A5000001455")[0] : (await loadGenome()).researchers.find(r => !visible.has(r.id));
  assert.ok(outside, "a bounded window must leave searchable researchers outside it");
  const search = await fetch(`${baseUrl}/api/genome/search?q=${outside.id}`);
  assert.equal((await search.json()).researchers[0].id, outside.id);
  const profile = await fetch(`${baseUrl}/api/genome/profile/${outside.id}`);
  assert.equal(profile.status, 200);
  assert.deepEqual((await profile.json()).publications.map(p => p.id).sort(), [...outside.publications].sort());
  assert.equal((await fetch(`${baseUrl}/api/genome/view?affiliation=invalid`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/genome/view?group=unknown`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/genome/profile/not-an-author`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/genome/profile/A0`)).status, 404);
});


test("observatory aggregates and secondary network route are available", async () => {
  const response = await fetch(`${baseUrl}/api/observatory`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.fields.reduce((sum, field) => sum + field.count, 0), (expected.corpus?.eligible ?? expected.publications));
  assert.equal(data.coverage.review, "pending");
  assert.equal(data.geography.unmapped + data.geography.locations.length, expected.institutions);
  assert.deepEqual(data.geography.locations.map(l => l.id).sort(), ['I185261750','I200719446','I40120149','I901861585'].sort());
  assert.ok(!data.geography.attribution.some(c => /OpenStreetMap|Melbourne/.test(c.name)));
  assert.ok(data.discovery.suggestions.every(s => s.a.field !== s.b.field));
  const network = await fetch(`${baseUrl}/network`);
  assert.equal(network.status, 200);
  assert.match(await network.text(), /Research connectome/);
  const atlas = await fetch(`${baseUrl}/atlas`);
  assert.equal(atlas.status, 200);
  assert.match(await atlas.text(), /Collaboration atlas/);
});

test("local typography and public-domain basemap are available without external requests", async () => {
  const font = await fetch(`${baseUrl}/fonts/geist-latin.woff2`);
  assert.equal(font.status, 200);
  assert.equal(Buffer.from(await font.arrayBuffer()).subarray(0, 4).toString(), 'wOF2');
  const land = await fetch(`${baseUrl}/geo/world-land.geojson`);
  assert.equal(land.status, 200);
  const geo = await land.json();
  assert.equal(geo.type, 'FeatureCollection');
  assert.equal(geo.features.length, 127);
  assert.ok(geo.features.every(f => f.geometry.type === 'Polygon'));
});

test("intelligence endpoint supplies bounded source-backed analyses and validated mentor queries", async () => {
  const response = await fetch(`${baseUrl}/api/intelligence`);
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.scope.indexed, expected.researchers);
  assert.equal(report.scope.renderCap, 800);
  assert.ok(report.connections.length <= 20);
  assert.ok(report.connectors.every(c => c.evidenceA.length && c.evidenceB.length));
  assert.ok(report.trends.topics.every(t => t.evidenceLater.length >= 10));
  assert.ok(!Object.hasOwn(report, "sources"));
  const mentors = await fetch(`${baseUrl}/api/intelligence?mode=mentors&q=cancer`);
  const results = await mentors.json();
  assert.equal(mentors.status, 200);
  assert.equal(results.query, "cancer");
  assert.ok(results.results.every(m => m.papers.length && m.matchedTopics.length));
  assert.equal((await fetch(`${baseUrl}/api/intelligence?mode=unknown`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/intelligence?mode=mentors&field=unknown`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/intelligence?q=${"x".repeat(129)}`)).status, 400);
});


test("corpus evidence endpoint pages source records, distinguishes future metadata and rejects invalid requests", async () => {
  const request = value => fetch(`${baseUrl}/api/evidence`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)});
  if (!expected.corpus) { assert.equal((await request({kind:"international"})).status,400); return; }
  const a = await (await request({kind:"international",limit:3})).json();
  const b = await (await request({kind:"international",limit:3,offset:3})).json();
  assert.ok(a.total>10000); assert.equal(a.papers.length,3);
  assert.ok(b.papers.every(p=>!a.papers.some(q=>q.id===p.id)));
  assert.ok(a.papers.every(p=>p.date<=expected.corpus.asOf&&!p.future));
  const future = await (await request({kind:"ids",ids:["W7238849658"]})).json();
  assert.equal(future.papers[0].future,true); assert.equal(future.papers[0].date,"2027-02-02");
  for (const value of [{kind:"invalid"},{ids:["bad"]},{limit:51},{offset:-1},[]]) assert.equal((await request(value)).status,400);
});

test("data rights, crawler exclusion, outbound privacy and licence notices are served", async()=>{
 const response=await fetch(`${baseUrl}/about`);assert.equal(response.status,200);
 assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow, noarchive');assert.equal(response.headers.get('referrer-policy'),'no-referrer');
 const html=await response.text();for(const text of ['Data rights &amp; research accuracy','current appointments are unverified','corrections','THIRD_PARTY_NOTICES.txt','Open Government Licence','GeoNames','Retraction status'])assert.ok(html.includes(text),text);
 const robots=await (await fetch(`${baseUrl}/robots.txt`)).text();assert.match(robots,/Disallow: \//);
 const notices=await fetch(`${baseUrl}/THIRD_PARTY_NOTICES.txt`);assert.equal(notices.status,200);const body=await notices.text();assert.match(body,/Permission is hereby granted/);assert.match(body,/LGPL/);
 const query=await fetch(`${baseUrl}/api/genome/search?q=A5000001455`);assert.equal(query.headers.get('x-robots-tag'),'noindex, nofollow, noarchive');
 if(expected.corpus){const c=await loadCorpus(),id=c.db.prepare('SELECT id FROM people WHERE flagged=1 LIMIT 1').get().id;const profile=await (await fetch(`${baseUrl}/api/genome/profile/${id}`)).json();assert.equal(profile.researchers.find(r=>r.id===id).identityReview,'reported-orcid-conflict');}
});

test('patched production handlers return bounded HEAD responses and keep source artifacts private', async () => {
 for (const route of ['/', '/api/freshness', '/api/latest?limit=1', '/api/genome/search?q=Landman']) {
  const response = await fetch(`${baseUrl}${route}`, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
  assert.equal(response.status, 200, route);
  assert.equal(await response.text(), '', route);
 }
 for (const route of ['/package-lock.json', '/data/active.json', '/.next/server/app-paths-manifest.json', '/design-previews/research-strata.html']) {
  assert.equal((await fetch(`${baseUrl}${route}`)).status, 404, route);
 }
});
