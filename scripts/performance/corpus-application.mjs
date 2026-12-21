// Offline local measurements. Run with VANDYGENOME_SNAPSHOT=corpus-<validated snapshot>.
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { stat } from 'node:fs/promises';
import { loadCorpus } from '../../src/lib/genome/corpus.ts';
const time = fn => { const start=performance.now(); const value=fn(); return {value,ms:performance.now()-start}; };
const began=performance.now(),c=await loadCorpus(),coldLoadMs=performance.now()-began;
const memory=()=>({rssBytes:process.memoryUsage().rss,heapUsedBytes:process.memoryUsage().heapUsed});
const coldMemory=memory(),views={};
for(const limit of [240,800]){
 const r=time(()=>c.view({group:'all',affiliation:'all',minWorks:1,limit,focus:null}));
 const body=JSON.stringify(r.value);
 views[limit]={ms:r.ms,nodes:r.value.data.researchers.length,links:r.value.data.links.length,jsonBytes:Buffer.byteLength(body),gzipBytes:gzipSync(body).length};
}
const series=(fn,n=20)=>{const values=Array.from({length:n},()=>time(fn).ms).sort((a,b)=>a-b);return {p50ms:values[Math.floor((n-1)*.5)],p95ms:values[Math.floor((n-1)*.95)],maxMs:values.at(-1)};};
const search=series(()=>c.search('Bennett Landman'));
const mentors={};for(const [q,f]of[['cancer','all'],['machine learning','all'],['and','all'],['research','all'],['','https://openalex.org/fields/17'],['zz-no-such-topic','all']]){
 const r=time(()=>c.mentors(q,f));mentors[q||'discipline-only']={ms:r.ms,total:r.value.total,returned:r.value.results.length};
}
const profile=time(()=>c.profile('A5088359901'));
const evidence=time(()=>c.evidence({kind:'international',limit:5}));
const plans={};for(const [key,sql,args]of[
 ['byline','SELECT work FROM bylines WHERE person=?',['A5000001455']],
 ['coauthor','SELECT a,b FROM links WHERE a=? OR b=?',['A5000001455','A5000001455']],
 ['country','SELECT work FROM country_work WHERE country=?',['GB']],
 ['name','SELECT DISTINCT id FROM names_fts WHERE names_fts MATCH ?',['"bennett"* AND "landman"*']],
 ])plans[key]=c.db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args);
const stats=await stat(`data/processed/${c.snapshot}/app.sqlite3`);
console.log(JSON.stringify({snapshot:c.snapshot,node:process.version,coldLoadMs,coldMemory,views,search,mentors,largestProfile:{ms:profile.ms,researchers:profile.value.researchers.length,publications:profile.value.publications.length,jsonBytes:Buffer.byteLength(JSON.stringify(profile.value))},internationalEvidence:{ms:evidence.ms,total:evidence.value.total},summaryBytes:{atlas:Buffer.byteLength(JSON.stringify(c.atlas)),intelligence:Buffer.byteLength(JSON.stringify(c.intelligence))},finalMemory:memory(),maxRssBytes:process.resourceUsage().maxRSS*1024,databaseBytes:stats.size,coverage:c.coverage,analyses:{scope:c.intelligence.scope,connections:c.intelligence.connections.length,similar:c.intelligence.similar.length,connectors:c.intelligence.connectors.length,mentorLeads:c.intelligence.mentors.total,trends:c.intelligence.trends,international:c.intelligence.international.count,leadingField:c.intelligence.concentrations.fields[0]},plans},null,2));
