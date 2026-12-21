// Local Node measurements; not remote latency or camera FPS. No network requests.
import {performance} from 'node:perf_hooks';
import {gzipSync} from 'node:zlib';
import {loadGenome} from '../../src/lib/genome/data.ts';
import {loadAtlas} from '../../src/lib/observatory/data.ts';
import {loadIntelligence} from '../../src/lib/intelligence/data.ts';
const time=async(fn)=>{const t=performance.now();const value=await fn();return{value,ms:performance.now()-t};};
const genome=await time(()=>loadGenome()),atlas=await time(()=>loadAtlas()),engine=await time(()=>loadIntelligence());
const sample=[];for(let i=0;i<20;i++)sample.push((await time(()=>engine.value.mentors('machine learning'))).ms);sample.sort((a,b)=>a-b);
const body=JSON.stringify(engine.value.overview);
console.log(JSON.stringify({snapshot:genome.value.snapshot,node:process.version,genomeLoadMs:genome.ms,atlasLoadMs:atlas.ms,intelligenceBuildMs:engine.ms,
 mentorQueryP50ms:sample[9],mentorQueryP95ms:sample[18],jsonBytes:Buffer.byteLength(body),gzipBytes:gzipSync(body).length,
 scope:engine.value.overview.scope,connections:engine.value.overview.connections.length,similar:engine.value.overview.similar.length,connectors:engine.value.overview.connectors.length,risingTopics:engine.value.overview.trends.topics.length,mentorLeads:engine.value.overview.mentors.total,internationalWorks:engine.value.overview.international.count},null,2));
