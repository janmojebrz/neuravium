import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { packGenome, unpackGenome } from "../src/lib/genome/transport.ts";
import { loadGenome, PILOT_SNAPSHOT as SNAPSHOT } from "../src/lib/genome/data.ts";
import { selectGraph, searchResearchers, MAX_NODES, MAX_LINKS } from "../src/lib/genome/graph.ts";

const data = await loadGenome(SNAPSHOT);
const defaults = { group: "all", affiliation: "all", minWorks: 1, limit: 240, focus: null };

test("real snapshot projection preserves counts and publication-time VU/VUMC separation", async () => {
  assert.equal(data.coverage.publications, 500);
  assert.equal(data.researchers.length, 13136);
  assert.equal(data.links.length, 38721);
  assert.equal(data.coverage.omitted, 16);
  assert.equal(data.coverage.from, "2026-11-01");
  assert.equal(data.coverage.to, "2026-12-03");
  const raw = JSON.parse(await readFile(`data/processed/${SNAPSHOT}/researchers.json`, "utf8"));
  const source = new Map(raw.map(r => [r.id.split("/").at(-1), r]));
  for (const researcher of data.researchers) {
    const r = source.get(researcher.id);
    assert.equal(researcher.affiliation === "vu", r.institution_ids.includes("https://openalex.org/I200719446"));
    if (researcher.affiliation === "vumc") {
      assert.ok(r.institution_ids.includes("https://openalex.org/I901861585"));
      assert.ok(!r.institution_ids.includes("https://openalex.org/I200719446"));
    }
  }
  assert.equal(data.coverage.vu + data.coverage.vumc + data.coverage.external + data.coverage.unknown, 13136);
});

test("discipline labels derive from real primary-topic fields, not invented communities", () => {
  const stassun = data.researchers.find(r => r.id === "A5088359901");
  assert.equal(stassun.name, "Keivan Guadalupe Stassun");
  assert.equal(data.groups.find(g => g.id === stassun.group).name, "Physics and Astronomy");
  assert.equal(new Set(data.groups.map(g => g.color)).size, data.groups.length);
  for (const p of data.publications) for (const id of p.topics) assert.ok(data.topics[id]);
});

test("bounded defaults retain only observed, referentially valid edges and both affiliations", () => {
  const graph = selectGraph(data, defaults);
  assert.equal(graph.nodes.length, 240);
  assert.ok(graph.nodes.some(n => n.affiliation === "vu"));
  assert.ok(graph.nodes.some(n => n.affiliation === "external"));
  assert.ok(graph.links.length > 0);
  const ids = new Set(graph.nodes.map(n => n.id));
  const source = new Set(data.links.map(e => `${e.source}|${e.target}|${e.weight}`));
  for (const e of graph.links) {
    assert.ok(ids.has(e.source) && ids.has(e.target));
    assert.ok(source.has(`${e.source}|${e.target}|${e.weight}`));
    assert.equal(e.publications.length, e.weight);
  }
  assert.deepEqual(selectGraph(data, defaults), graph);
});

test("node and link caps apply even to invalid or extreme limit requests", () => {
  for (const limit of [100000, Infinity, NaN, -4]) {
    const g = selectGraph(data, { ...defaults, limit });
    assert.ok(g.nodes.length <= MAX_NODES);
    assert.ok(g.links.length <= MAX_LINKS);
    assert.ok(g.nodes.length >= 1);
  }
});

test("discipline, affiliation, and minimum-work filters intersect without leaking focused nodes", () => {
  const group = data.groups.find(g => g.name === "Medicine").id;
  const filters = { ...defaults, group, affiliation: "vu", minWorks: 2, focus: "A5000028915" };
  const g = selectGraph(data, filters);
  assert.ok(g.nodes.length > 0);
  for (const n of g.nodes) {
    assert.equal(n.group, group); assert.equal(n.affiliation, "vu"); assert.ok(n.publications.length >= 2);
  }
  assert.equal(selectGraph(data, { ...defaults, minWorks: 99999 }).nodes.length, 0);
});

test("full-pilot search finds a real researcher outside the bounded initial scene", () => {
  const ids = new Set(selectGraph(data, defaults).nodes.map(n => n.id));
  const hidden = data.researchers.find(r => !ids.has(r.id) && r.name.length > 8);
  const results = searchResearchers(data.researchers, hidden.name);
  assert.ok(results.some(r => r.id === hidden.id));
  assert.equal(searchResearchers(data.researchers, "not a researcher 99999999").length, 0);
  assert.equal(searchResearchers(data.researchers, "   ").length, 0);
});

test("focused neighborhoods include the selected real researcher without bypassing the node cap", () => {
  const selected = data.researchers.find(r => r.id === "A5088359901");
  const g = selectGraph(data, { ...defaults, focus: selected.id, limit: 80 });
  assert.equal(g.nodes[0].id, selected.id);
  assert.equal(g.nodes.length, 80);
  assert.ok(g.links.some(e => e.source === selected.id || e.target === selected.id));
});

test("browser projection is compact and contains no raw cache, request URLs, or credentials", () => {
  const packed = packGenome(data);
  assert.deepEqual(unpackGenome(packed), data);
  const json = JSON.stringify(packed);
  assert.ok(gzipSync(json).byteLength < 1_500_000);
  assert.ok(Buffer.byteLength(json) < 7_000_000, `payload too large: ${Buffer.byteLength(json)}`);
  assert.ok(!json.includes('"api_key"'));
  assert.ok(!json.includes('"sources"'));
  assert.ok(data.researchers.every(r => /^A\d+$/.test(r.id)));
});
