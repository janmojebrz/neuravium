// Local SQLite measurements; never contacts OpenAlex or changes the active pointer.
import {performance} from 'node:perf_hooks';
import {latest} from '../../src/lib/latest/data.ts';
import {loadCorpus} from '../../src/lib/genome/corpus.ts';
import {SNAPSHOT} from '../../src/lib/genome/active.ts';
const base={q:'',field:'all',days:90,order:'newest',offset:0,limit:25};
const began=performance.now(),initial=await latest(base),coldMs=performance.now()-began,c=await loadCorpus();
const measure=async fn=>{const start=performance.now();const value=await fn();return {ms:performance.now()-start,value};};
const queries={};
for(const [name,params]of Object.entries({recent:base,title:{...base,q:'epilepsy'},researcher:{...base,q:'Bennett Landman'},discipline:{...base,field:'https://openalex.org/fields/17'},allHistory:{...base,days:0}})){
 const values=[];let total;
 for(let i=0;i<20;i++){const r=await measure(()=>latest(params));values.push(r.ms);total=r.value.total;}
 values.sort((a,b)=>a-b);queries[name]={p50ms:values[9],p95ms:values[18],maxMs:values.at(-1),total};
}
const nameValues=[];for(let i=0;i<20;i++){const start=performance.now();c.search('Bennett Landman');nameValues.push(performance.now()-start);}nameValues.sort((a,b)=>a-b);
const view=await measure(()=>c.view({group:'all',affiliation:'all',minWorks:1,limit:800,focus:null}));
console.log(JSON.stringify({snapshot:SNAPSHOT,node:process.version,coldPublicationMs:coldMs,queries,researcherSearch:{p50ms:nameValues[9],p95ms:nameValues[18]},boundedView:{ms:view.ms,nodes:view.value.data.researchers.length,links:view.value.data.links.length},jsonPageBytes:Buffer.byteLength(JSON.stringify(initial)),rssBytes:process.memoryUsage().rss,maxRssBytes:process.resourceUsage().maxRSS*1024,coverage:initial.freshness,scope:'Local warm queries, 20 repetitions; cold call includes hash verification/open. Concurrent build load may affect timings; no browser/GPU FPS claim.'},null,2));
