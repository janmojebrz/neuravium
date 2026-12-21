import assert from 'node:assert/strict';
import test from 'node:test';
import { loadGenome, PILOT_SNAPSHOT } from '../src/lib/genome/data.ts';
import { selectGraph, MAX_LINKS } from '../src/lib/genome/graph.ts';
import { AXON_SEGMENTS, fieldColor, identitySeed, neuronRadius, neuralColor, sampleAxon } from '../src/lib/genome/connectome.ts';

const data = await loadGenome(PILOT_SNAPSHOT);
const graph = selectGraph(data, { group:'all', affiliation:'all', minWorks:1, limit:240, focus:null });

test('curved axons retain the exact endpoints of every real selected coauthorship', () => {
  const points = new Map(graph.nodes.map((n,i)=>[n.id,[i*2,Math.sin(i)*80,Math.cos(i)*30]]));
  for(const e of graph.links){
    const a=points.get(e.source),b=points.get(e.target);
    const curve=sampleAxon(a,b,identitySeed(e.source),identitySeed(e.target));
    assert.equal(curve.length,(AXON_SEGMENTS+1)*3);
    assert.ok([...curve].every(Number.isFinite));
    for(let axis=0;axis<3;axis++){
      assert.ok(Math.abs(curve[axis]-a[axis])<1e-4);
      assert.ok(Math.abs(curve[AXON_SEGMENTS*3+axis]-b[axis])<1e-4);
    }
    assert.deepEqual(sampleAxon(a,b,identitySeed(e.source),identitySeed(e.target)),curve);
  }
  assert.equal(graph.links.length,524);
  assert.ok(MAX_LINKS*(AXON_SEGMENTS+1)*2<=101000,'GPU vertex budget remains bounded');
});

test('branch sampling handles coincident source positions without inventing a new endpoint', () => {
  const point=[1,2,3];
  const curve=sampleAxon(point,point,.3,.9);
  for(let i=0;i<curve.length;i++)assert.ok(Math.abs(curve[i]-point[i%3])<1e-5);
});

test('neuron size is bounded and increases only with the documented metadata counts', () => {
  assert.ok(neuronRadius(5,5)>neuronRadius(1,1));
  assert.ok(neuronRadius(1,20)>neuronRadius(1,1));
  assert.ok(neuronRadius(100000,100000)<=4.7);
  for(const n of graph.nodes)assert.ok(Number.isFinite(neuronRadius(n.publications.length,n.connections)));
});

test('obsidian colors and branch seeds are deterministic presentation values, independent of source affiliations', () => {
  assert.equal(neuralColor(0,true),'#8590ab');
  assert.equal(new Set(data.groups.map((g,i)=>neuralColor(i,g.id==='unclassified'))).size,data.groups.length);
  for(const n of graph.nodes){const seed=identitySeed(n.id);assert.ok(seed>=0&&seed<1);assert.equal(seed,identitySeed(n.id));}
  assert.ok(data.researchers.some(n=>n.affiliation==='vumc'));
  assert.equal(data.coverage.vu,1025);
});

// A discipline keeps its identity when filters reorder the visible field list.
test('field colors follow stable classification IDs across views and filtering', () => {
  const palette = new Map(data.groups.map(g => [g.id, fieldColor(g.id)]));
  for (const g of [...data.groups].reverse()) assert.equal(fieldColor(g.id), palette.get(g.id));
  assert.equal(new Set(palette.values()).size, data.groups.length);
  assert.equal(fieldColor('unclassified'), '#8590ab');
  assert.equal(fieldColor('https://openalex.org/fields/27'), fieldColor('27'));
});
