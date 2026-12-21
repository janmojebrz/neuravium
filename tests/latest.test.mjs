import assert from 'node:assert/strict';
import test from 'node:test';
import {latest,parseLatest,freshness} from '../src/lib/latest/data.ts';
import {loadCorpus} from '../src/lib/genome/corpus.ts';
import {SNAPSHOT} from '../src/lib/genome/active.ts';

const base={q:'',field:'all',days:90,order:'newest',offset:0,limit:25};
const corpus=SNAPSHOT.startsWith('corpus-')?await loadCorpus():null;
test('publication query input is bounded and sorting cannot become SQL',()=>{
 for(const q of ['days=-1','offset=-2','offset=10001','limit=100000','order=DROP+TABLE','q='+('x'.repeat(129))])assert.throws(()=>parseLatest(new URLSearchParams(q)));
 assert.deepEqual(parseLatest(new URLSearchParams()),base);
});
test('latest research has exact eligible denominators and deterministic chronological paging',{skip:!corpus},async()=>{
 const result=await latest(base),next=await latest({...base,offset:25});
 const end=new Date(corpus.coverage.corpus.asOf+'T00:00:00Z');end.setUTCDate(end.getUTCDate()-89);
 const count=corpus.db.prepare('SELECT count(*) n FROM publications WHERE eligible=1 AND date>=?').get(end.toISOString().slice(0,10)).n;
 assert.equal(result.total,count);assert.equal(result.papers.length,25);
 assert.ok(result.papers.every(p=>p.date<=corpus.coverage.corpus.asOf&&p.id!=='W7238849658'));
 assert.equal(new Set([...result.papers,...next.papers].map(p=>p.id)).size,50);
 for(let i=1;i<result.papers.length;i++)assert.ok(result.papers[i-1].date>=result.papers[i].date);
 for(const p of result.papers)for(const a of p.authors)assert.equal(Object.getPrototypeOf(a),Object.prototype,'RSC boundary requires plain authors, not native SQLite null-prototype rows');
 for(const p of result.papers)for(const a of p.authors){
  const byline=corpus.db.prepare('SELECT vu,vumc FROM bylines WHERE work=? AND person=?').get(p.id,a.id);
  if(byline.vu)assert.equal(a.affiliation,'vu');else if(byline.vumc)assert.equal(a.affiliation,'vumc');else assert.notEqual(a.affiliation,'vu');
 }
});
test('publication affiliation does not inherit a VU role from a different paper',{skip:!corpus},()=>{
 const row=corpus.db.prepare("SELECT b.person,b.work FROM bylines b JOIN people p ON p.id=b.person WHERE b.vu=0 AND p.affiliation='vu' LIMIT 1").get();
 assert.ok(row);assert.notEqual(corpus.publicationAffiliations(row.work,[row.person]).get(row.person),'vu');
});
test('publication search, discipline filtering, oldest-first and no-match results are source-backed',{skip:!corpus},async()=>{
 const result=await latest({...base,q:'epilepsy'});
 assert.ok(result.total>0);assert.ok(result.papers.every(p=>p.authors.length>0));
 const names=await latest({...base,q:result.papers[0].authors[0].name});assert.ok(names.total>0);
 const filtered=await latest({...base,field:'https://openalex.org/fields/17',order:'oldest'});
 assert.ok(filtered.papers.every(p=>p.field==='https://openalex.org/fields/17'));
 assert.ok(filtered.papers[0].date<=filtered.papers.at(-1).date);
 assert.equal((await latest({...base,q:'zzzz-no-such-research-unique'})).total,0);
 await assert.rejects(()=>latest({...base,field:'not-a-real-discipline'}));
});
test('freshness distinguishes source collection, publication dates and unavailable indexing dates',{skip:!corpus},async()=>{
 const f=await freshness(),result=await latest({...base,days:0});
 assert.equal(f.accepted,corpus.coverage.publications);assert.equal(f.eligible,corpus.coverage.corpus.eligible);
 assert.equal(f.scheduleEnabled,false);assert.match(f.limitations,/Late-indexed older/);
 assert.equal(result.total,f.eligible);assert.ok(f.lastSuccessfulUpdate.includes('T'));
 if(!f.window)assert.ok(result.papers.every(p=>p.indexedAt===null&&p.firstObservedAt===null));
});
