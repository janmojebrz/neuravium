import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {loadCorpus} from '../genome/corpus.ts';
import {SNAPSHOT} from '../genome/active.ts';
import type {Freshness, LatestQuery, LatestResult, LatestPaper} from './types.ts';

export const FRESHNESS_LIMITATION='Free discovery covers a bounded publication-date window, not when records were indexed. Late-indexed older publications, older corrections and removed/merged records may be missed. Historical coverage remains incomplete; bylines do not establish current appointments.';
const indexes=new Map<string,Promise<DatabaseSync>>();
async function index(snapshot:string){
 if(!indexes.has(snapshot))indexes.set(snapshot,(async()=>{
  const c=await loadCorpus(snapshot);
  const dir=path.join(process.cwd(),'data/indexes',snapshot);
  const manifest=JSON.parse(await readFile(path.join(process.cwd(),'data/processed',snapshot,'manifest.json'),'utf8'));
  const im=JSON.parse(await readFile(path.join(dir,'manifest.json'),'utf8'));
  const digest=createHash('sha256');for await(const chunk of createReadStream(path.join(dir,'latest.sqlite3')))digest.update(chunk);
  if(im.projection_sha256!==manifest.database_sha256||digest.digest('hex')!==im.sha256)throw new Error('Publication index checksum mismatch');
  const db=new DatabaseSync(path.join(dir,'latest.sqlite3'),{readOnly:true});
  db.exec('PRAGMA query_only=ON;PRAGMA cache_size=-8192;PRAGMA mmap_size=0');
  const hash=db.prepare("SELECT value FROM meta WHERE key='projection_hash'").get() as {value:string}|undefined;
  if(hash?.value!==manifest.database_sha256){db.close();throw new Error('Latest index does not match the active projection');}
  if((db.prepare('SELECT count(*) n FROM papers').get() as {n:number}).n!==c.coverage.corpus!.eligible){db.close();throw new Error('Latest index coverage mismatch');}
  return db;
 })().catch(e=>{indexes.delete(snapshot);throw e;}));
 return indexes.get(snapshot)!;
}
export async function freshness(snapshot=SNAPSHOT):Promise<Freshness>{
 const c=await loadCorpus(snapshot),coverage=c.coverage;
 const manifest=JSON.parse(await readFile(path.join(process.cwd(),'data/processed',snapshot,'manifest.json'),'utf8'));
 let status:{state?:string;attemptedAt?:string;run?:string}={};
 try{status=JSON.parse(await readFile(path.join(process.cwd(),'data/raw/updates/status.json'),'utf8'));}catch{/* No update attempted. */}
 const f=manifest.freshness;
 const states=['starting','awaiting_free_key','collecting','collected','needs_review','building','candidate_ready','failed_checkpoint_preserved','interrupted_checkpoint_preserved','activated_locally'];
 let successful=manifest.built_at,active=false;
 try{const pointer=JSON.parse(await readFile(path.join(process.cwd(),'data/active.json'),'utf8'));active=pointer.snapshot===snapshot;if(active)successful=pointer.activated_at??successful;}catch{/* Snapshot override remains valid without a pointer. */}
 const reviewRequired=!!f?.reviewRequired&&!active;
 const state=reviewRequired?'exclusion_approval_required':status.state==='activated_locally'&&status.run!==f?.run?'restart_required':status.state==='exclusion_approval_required'?'needs_review':states.includes(status.state??'')?status.state!:'not_started';
 return {snapshot,lastSuccessfulUpdate:successful,sourceCollectedAt:f?.sourceCheckedAt??coverage.retrieved,from:coverage.from,through:coverage.to,
  accepted:coverage.publications,indexedResearchers:coverage.researchers,eligible:coverage.corpus!.eligible,quarantined:coverage.corpus!.quarantined,future:coverage.corpus!.future,
  mode:f?.mode??'pinned-corpus',window:f?.window,updateState:state,
  attemptedAt:typeof status.attemptedAt==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(status.attemptedAt)?status.attemptedAt:null,scheduleEnabled:false,reviewRequired,limitations:FRESHNESS_LIMITATION};
}
export function parseLatest(params:URLSearchParams):LatestQuery{
 const q=params.get('q')??'',field=params.get('field')??'all',days=Number(params.get('days')??90),order=params.get('order')??'newest',offset=Number(params.get('offset')??0),limit=Number(params.get('limit')??25);
 if(q.length>128||!['newest','oldest'].includes(order)||![7,30,90,365,0].includes(days)||!Number.isInteger(offset)||offset<0||offset>10000||!Number.isInteger(limit)||limit<1||limit>50)throw new Error('Invalid publication query');
 return {q:q.trim(),field,days,order:order as LatestQuery['order'],offset,limit};
}
export async function latest(query:LatestQuery,snapshot=SNAPSHOT):Promise<LatestResult>{
 const c=await loadCorpus(snapshot),db=await index(snapshot),f=await freshness(snapshot);
 if(query.field!=='all'&&!c.groups.some(g=>g.id===query.field))throw new Error('Invalid discipline');
 const where=['date<=?'],args:(string|number)[]=[c.coverage.corpus!.asOf];
 if(query.days){const from=new Date(c.coverage.corpus!.asOf+'T00:00:00Z');from.setUTCDate(from.getUTCDate()-query.days+1);where.push('date>=?');args.push(from.toISOString().slice(0,10));}
 if(query.field!=='all'){where.push('field=?');args.push(query.field);}
 if(query.q){
  const tokens=query.q.split(/\s+/).filter(Boolean).map(t=>'"'+t.replaceAll('"','""')+'"*').join(' AND ');
  where.push('rowid IN (SELECT rowid FROM papers_fts WHERE papers_fts MATCH ?)');args.push(tokens);
 }
 const clause=where.join(' AND ');
 const total=(db.prepare('SELECT count(*) n FROM papers WHERE '+clause).get(...args) as {n:number}).n;
 const rows=db.prepare('SELECT * FROM papers WHERE '+clause+' ORDER BY date '+(query.order==='newest'?'DESC':'ASC')+',id LIMIT ? OFFSET ?').all(...args,query.limit,query.offset) as {id:string;title:string|null;date:string;field:string;type:string|null;source_created:string|null;source_updated:string|null;observed:string|null;verified:string|null}[];
 const people=c.db.prepare("SELECT p.id,p.name,CASE WHEN b.vu=1 THEN 'vu' WHEN b.vumc=1 THEN 'vumc' WHEN p.affiliation='unknown' THEN 'unknown' ELSE 'external' END affiliation FROM bylines b JOIN people p ON p.id=b.person WHERE b.work=? ORDER BY b.vu DESC,p.name,p.id LIMIT 8");
 const count=c.db.prepare('SELECT count(*) n FROM bylines WHERE work=?');
 const body=c.db.prepare('SELECT body FROM publications WHERE id=?');
 const papers:LatestPaper[]=rows.map(r=>{
  const selected=people.all(r.id) as LatestPaper['authors'],affiliations=c.publicationAffiliations(r.id,selected.map(a=>a.id));
  return {id:r.id,title:r.title,date:r.date,field:r.field,discipline:c.groups.find(g=>g.id===r.field)?.name??'Unclassified',type:r.type,
   doi:JSON.parse((body.get(r.id) as {body:string}).body).doi,authors:selected.map(a=>({id:a.id,name:a.name,affiliation:affiliations.get(a.id)??'unknown'})),authorCount:(count.get(r.id) as {n:number}).n,
   indexedAt:r.source_created,sourceUpdatedAt:r.source_updated,firstObservedAt:r.observed,verifiedAt:r.verified};
 });
 return {snapshot,query,total,papers,freshness:f};
}
