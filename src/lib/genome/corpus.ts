import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Filters, GenomeData, Researcher, Publication, Edge } from './types.ts';
import type { Atlas, AtlasPaper } from '../observatory/types.ts';
import { reviewedGeography } from '../observatory/geographic-policy.ts';
import { abbreviations } from '../observatory/model.ts';
import type { Engine } from '../intelligence/model.ts';
import type { Intelligence, MentorResults } from '../intelligence/types.ts';
import { publicResearcher } from './identity.ts';
import { packGenome } from './transport.ts';
import { SNAPSHOT, validSnapshot } from './active.ts';

type Row = Record<string, string | number | null>;
const cached = new Map<string, Promise<Corpus>>();
export function loadCorpus(snapshot = SNAPSHOT) {
  if (!validSnapshot(snapshot) || !snapshot.startsWith('corpus-')) return Promise.reject(new Error('Invalid corpus snapshot'));
  if (!cached.has(snapshot)) cached.set(snapshot, prepare(snapshot).catch(e => { cached.delete(snapshot); throw e; }));
  return cached.get(snapshot)!;
}
async function prepare(snapshot: string) {
  const root=path.join(process.cwd(),'data/processed',snapshot),manifest=JSON.parse(await readFile(path.join(root,'manifest.json'),'utf8'));
  if(manifest.format!=='corpus-app-2'||manifest.validation?.quick_check!=='ok'||!Number.isInteger(manifest.validation.works)||manifest.validation.works<1||!Number.isInteger(manifest.validation.people)||manifest.validation.people<1)throw new Error('Unvalidated application corpus');
  const sourcePath=path.resolve(process.cwd(),manifest.source_database??'');
  if(!sourcePath.startsWith(path.join(process.cwd(),'data/raw')+path.sep)||!sourcePath.endsWith('.sqlite3'))throw new Error('Invalid source database path');
  const source=await stat(sourcePath);
  if(source.size!==manifest.source_size || Math.abs(source.mtimeMs*1e6-manifest.source_mtime_ns)>1e6)throw new Error('Rebuild the application projection after source changes');
  const file=path.join(root,'app.sqlite3'),hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  if(hash.digest('hex')!==manifest.database_sha256)throw new Error('Corpus application checksum mismatch');
  const db=new DatabaseSync(file,{readOnly:true});
  const counts=db.prepare('SELECT (SELECT count(*) FROM publications) works,(SELECT count(*) FROM people) people').get() as Row;
  if(counts.works!==manifest.validation.works||counts.people!==manifest.validation.people){db.close();throw new Error('Corpus manifest counts disagree');}
  return new Corpus(snapshot,db,sourcePath);
}
export type EvidenceQuery = {kind?:string;id?:string;other?:string;field?:string;year?:string;within?:string;ids?:string[];offset?:number;limit?:number};
export class Corpus {
  readonly coverage: GenomeData['coverage']; readonly groups: GenomeData['groups']; readonly atlas: Atlas; readonly intelligence: Intelligence;
  private viewCache=new Map<string, ReturnType<Corpus['buildView']>>();
  readonly snapshot:string; readonly db:DatabaseSync; private source:DatabaseSync;
  constructor(snapshot:string,db:DatabaseSync,sourcePath=path.join(process.cwd(),"data/raw/full-corpus/corpus.sqlite3")){
    this.snapshot=snapshot;this.db=db;
    this.source=new DatabaseSync(sourcePath,{readOnly:true});
    this.source.exec("PRAGMA query_only=ON; PRAGMA cache_size=-4096; PRAGMA mmap_size=0");
    db.exec('PRAGMA query_only=ON; PRAGMA cache_size=-32768; PRAGMA mmap_size=0');
    this.coverage=this.meta('coverage');this.groups=this.meta('groups');this.atlas=this.meta('atlas');this.intelligence=this.meta('intelligence');
    for(const field of this.atlas.fields)field.short=abbreviations[field.name]??field.name;
    this.atlas.geography=reviewedGeography(this.atlas.geography);
    const names=new Intl.DisplayNames(['en'],{type:'region'});
    for(const c of this.atlas.geography.countries)c.name=names.of(c.code)??c.code;
    for(const c of this.intelligence.international.countries)c.name=names.of(c.code)??c.code;
  }
  private meta<T>(key:string):T {return JSON.parse((this.db.prepare('SELECT body FROM metadata WHERE key=?').get(key) as Row).body as string);}
  private rows(sql:string,args:(string|number)[]=[]){return this.db.prepare(sql).all(...args) as Row[];}
  private one(sql:string,args:(string|number)[]=[]){return this.db.prepare(sql).get(...args) as Row|undefined;}
  private people(ids:string[]):Researcher[] {if(!ids.length)return [];if(ids.length>500)return Array.from({length:Math.ceil(ids.length/500)},(_,i)=>this.people(ids.slice(i*500,(i+1)*500))).flat();return this.rows(`SELECT body,flagged FROM people WHERE id IN (${ids.map(()=>'?')})`,ids).map(r=>publicResearcher(JSON.parse(r.body as string),r.flagged===1));}
  private workTypes<T extends {id:string}>(papers:T[]):(T & {type?:string})[] {
    const types=new Map<string,string>();
    for(let offset=0;offset<papers.length;offset+=500){
      const ids=papers.slice(offset,offset+500).map(p=>'https://openalex.org/'+p.id);
      for(const row of this.source.prepare('SELECT id,type FROM works WHERE id IN ('+ids.map(()=>'?')+')').all(...ids) as Row[])types.set((row.id as string).split('/').at(-1)!,row.type as string);
    }
    return papers.map(p=>({...p,type:types.get(p.id)}));
  }
  publicationAffiliations(work:string,ids:string[]):Map<string,Researcher['affiliation']>{
    const row=this.source.prepare('SELECT body FROM works WHERE id=?').get('https://openalex.org/'+work) as {body:string}|undefined;
    const selected=new Set(ids),institutions=new Map<string,Set<string>>();
    if(row)for(const a of JSON.parse(row.body).authorships as {researcher_id:string|null;institution_ids:string[]}[]){
      const id=a.researcher_id?.split('/').at(-1);if(!id||!selected.has(id))continue;
      const set=institutions.get(id)??new Set<string>();for(const i of a.institution_ids)set.add(i);institutions.set(id,set);
    }
    return new Map(ids.map(id=>{const values=institutions.get(id)??new Set<string>();return [id,values.has('https://openalex.org/I200719446')?'vu':values.has('https://openalex.org/I901861585')?'vumc':values.size?'external':'unknown'];}));
  }
  private empty():GenomeData{return {snapshot:this.snapshot,coverage:this.coverage,groups:this.groups,researchers:[],publications:[],links:[],topics:{},institutions:{}};}
  search(query:string,limit=10):Researcher[]{
    const value=query.trim().slice(0,128);if(!value)return [];
    const id=value.replace(/^https:\/\/openalex.org\//,'');
    if(/^A\d+$/.test(id))return this.people([id]);
    if(/^(https:\/\/orcid.org\/)?\d{4}-/.test(value))return this.people(this.rows('SELECT id FROM orcids WHERE orcid=? LIMIT ?',[value.startsWith('http')?value:'https://orcid.org/'+value,limit]).map(r=>r.id as string));
    const tokens=value.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLowerCase().split(/\s+/).filter(Boolean).map(t=>'"'+t.replaceAll('"','""')+'"*').join(' AND ');
    return this.rows("SELECT p.body,p.flagged FROM people p JOIN (SELECT DISTINCT id FROM names_fts WHERE names_fts MATCH ?) n ON n.id=p.id ORDER BY (p.affiliation='vu') DESC,p.workcount DESC,p.name,p.id LIMIT ?",[tokens,limit]).map(r=>publicResearcher(JSON.parse(r.body as string),r.flagged===1));
  }
  view(filters:Filters){
    const key=JSON.stringify(filters);if(!this.viewCache.has(key)){
      const value=this.buildView(filters);this.viewCache.set(key,value);if(this.viewCache.size>8)this.viewCache.delete(this.viewCache.keys().next().value!);
    }return this.viewCache.get(key)!;
  }
  private buildView(f:Filters){
    if(f.group!=='all'&&!this.groups.some(g=>g.id===f.group))throw new Error('Unknown scientific field');
    const clauses=['p.workcount>=?'],args:(string|number)[]=[f.minWorks];
    if(f.group!=='all'){clauses.push('p.field=?');args.push(f.group);}if(f.affiliation!=='all'){clauses.push('p.affiliation=?');args.push(f.affiliation);}
    const where=clauses.join(' AND '),rank="(p.affiliation='vu') DESC,p.strength DESC,p.degree DESC,p.workcount DESC,p.id";
    const limit=Number.isFinite(f.limit)?Math.max(1,Math.min(800,Math.floor(f.limit))):240;
    const eligible=this.one('SELECT count(*) n FROM people p WHERE '+where,args)!.n as number;
    const selected=new Set<string>();
    if(f.focus&&this.one('SELECT id FROM people p WHERE p.id=? AND '+where,[f.focus,...args])){
      selected.add(f.focus);
      const neighbors=this.rows('SELECT p.id FROM links l JOIN people p ON p.id=CASE WHEN l.a=? THEN l.b ELSE l.a END WHERE (l.a=? OR l.b=?) AND '+where+' ORDER BY l.weight DESC,l.a,l.b LIMIT ?',[f.focus,f.focus,f.focus,...args,limit-1]);
      for(const r of neighbors)selected.add(r.id as string);
    }
    const ordered=this.rows('SELECT p.id FROM people p WHERE '+where+' ORDER BY '+rank+' LIMIT ?',[...args,limit]);
    const neighborStmt=this.db.prepare('SELECT p.id FROM links l JOIN people p ON p.id=CASE WHEN l.a=? THEN l.b ELSE l.a END WHERE (l.a=? OR l.b=?) AND '+where+' ORDER BY '+rank+' LIMIT 3');
    for(const r of ordered){if(selected.size>=limit)break;const id=r.id as string;selected.add(id);for(const n of neighborStmt.all(id,id,id,...args) as Row[])if(selected.size<limit)selected.add(n.id as string);}
    const ids=[...selected],slots=ids.map(()=>'?').join(',');
    const rows=ids.length?this.rows(`SELECT a,b,weight,papers FROM links WHERE a IN (${slots}) AND b IN (${slots}) ORDER BY weight DESC,a,b`,[...ids,...ids]):[];
    const byId=new Map(this.people(ids).map(r=>[r.id,r]));
    const links=rows.slice(0,2400).map(r=>({source:r.a as string,target:r.b as string,weight:r.weight as number,publications:JSON.parse(r.papers as string)}));
    return {data:packGenome({...this.empty(),researchers:ids.map(id=>byId.get(id)!),links}),eligible,totalLinks:rows.length};
  }
  defaultGenome():GenomeData {const value=this.view({group:'all',affiliation:'all',minWorks:1,limit:240,focus:null}).data;return {...value,links:value.links.map(([source,target,weight,publications])=>({source,target,weight,publications}))};}
  profile(id:string):GenomeData|null {
    const root=this.people([id])[0];if(!root)return null;
    const links:Edge[]=this.rows('SELECT a,b,weight,papers FROM links WHERE a=? OR b=? ORDER BY weight DESC,a,b',[id,id]).map(r=>({source:r.a as string,target:r.b as string,weight:r.weight as number,publications:JSON.parse(r.papers as string)}));
    const researchers=this.people([...new Set([id,...links.flatMap(e=>[e.source,e.target])])]);
    const publications=this.workTypes(this.rows('SELECT p.body FROM publications p JOIN bylines b ON b.work=p.id WHERE b.person=? ORDER BY p.date DESC,p.id',[id]).map(r=>JSON.parse(r.body as string) as Publication).map(p=>({...p,future:p.date>this.coverage.corpus!.asOf})));
    const topics:GenomeData['topics']={},institutions:GenomeData['institutions']={};
    const tids=[...new Set(publications.flatMap(p=>p.topics))];
    if(tids.length)for(const r of this.rows('SELECT id,body FROM entity WHERE id IN ('+tids.map(()=>'?')+')',tids)){const t=JSON.parse(r.body as string);topics[r.id as string]={name:t.display_name??r.id,field:t.field?.display_name??null};}
    const iids=[...new Set(researchers.flatMap(r=>r.institutions))];
    if(iids.length)for(const r of this.rows('SELECT id,body FROM entity WHERE id IN ('+iids.map(()=>'?')+')',iids))institutions[r.id as string]=JSON.parse(r.body as string).display_name??'Unresolved institution';
    return {...this.empty(),researchers,publications,links,topics,institutions};
  }
  evidence(query:EvidenceQuery):{papers:AtlasPaper[];total:number}{
    const kind=query.kind??'ids',args:(string|number)[]=[],parts=['p.eligible=1'];
    if(kind==='field'){parts.push('p.field=?');args.push(query.id??'');}
    else if(kind==='topic'){parts.push('p.primary_topic=?');args.push(query.id??'');}
    else if(kind==='date'){parts.push('p.year=?');args.push(Number(query.year));if(query.field&&query.field!=='all'){parts.push('p.field=?');args.push(query.field);}}
    else if(kind==='country'){parts.push('p.id IN (SELECT work FROM country_work WHERE country=?)');args.push(query.id??'');}
    else if(kind==='international')parts.push("p.id IN (SELECT work FROM country_work WHERE country!='US')");
    else if(kind==='institution'){parts.push('p.id IN (SELECT work FROM work_inst WHERE institution=?)');args.push(query.id??'');}
    else if(kind==='collaboration'){
      const cond:string[]=[];
      if(query.within!=='true')cond.push('a!=b');
      if(query.other){cond.push('a=? AND b=?');args.push(...[query.id??'',query.other].sort());}
      else if(query.id&&query.id!=='all'){cond.push('(a=? OR b=?)');args.push(query.id,query.id);}
      parts.push('p.id IN (SELECT work FROM field_pair'+(cond.length?' WHERE '+cond.join(' AND '):'')+')');
    }else if(kind==='ids'){
      const ids=(query.ids??[]).slice(0,10000);if(!ids.length)return{papers:[],total:0};parts.push('p.id IN ('+ids.map(()=>'?')+')');args.push(...ids);
      // Explicit evidence can include a future record: mark it, never date it backwards.
      parts[0]='1=1';
    }else throw new Error('Unknown evidence kind');
    const where=parts.join(' AND '),total=this.one('SELECT count(*) n FROM publications p WHERE '+where,args)!.n as number;
    const limit=Math.min(50,Math.max(0,query.limit??10)),offset=Math.max(0,Math.floor(query.offset??0));
    const papers=this.workTypes(this.rows('SELECT p.atlas FROM publications p WHERE '+where+' ORDER BY p.date DESC,p.id LIMIT ? OFFSET ?',[...args,limit,offset]).map(r=>JSON.parse(r.atlas as string) as AtlasPaper).map(p=>({...p,future:p.date>this.coverage.corpus!.asOf})));
    return{papers,total};
  }
  mentors(query='',field='all',limit=20):MentorResults {
    const words=query.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim().split(/\s+/).filter(Boolean);
    if(!words.length&&field==='all')return this.intelligence.mentors;
    if(!words.length){
      const count=this.one('SELECT count(*) n FROM mentors m JOIN people p ON p.id=m.person WHERE p.field=?',[field])!.n as number;
      const rows=this.rows('SELECT m.person,m.latest,m.works,p.body FROM mentors m JOIN people p ON p.id=m.person WHERE p.field=? ORDER BY m.works DESC,m.latest DESC,m.person LIMIT ?',[field,limit]);
      return {query,field,from:this.intelligence.mentors.from,total:count,results:rows.map(row=>{
        const r=JSON.parse(row.body as string) as Researcher;
        const papers=this.rows('SELECT b.work FROM bylines b JOIN publications p ON p.id=b.work WHERE b.person=? AND b.vu=1 AND p.eligible=1 ORDER BY p.date DESC,p.id',[r.id]).map(x=>x.work as string);
        const matchedTopics=this.rows('SELECT DISTINCT t.topic FROM bylines b JOIN topic_work t ON t.work=b.work JOIN publications p ON p.id=b.work WHERE b.person=? AND b.vu=1 AND p.eligible=1 LIMIT 8',[r.id]).map(x=>x.topic as string);
        return {person:{id:r.id,name:r.name,field:r.group,publications:r.publications.length,affiliation:r.affiliation},latestVu:row.latest as string,vuWorks:row.works as number,matchedWorks:papers.length,matchedTopics,papers};
      })};
    }
    const topics=Object.entries(this.atlas.topics).filter(([,name])=>words.every(w=>name.normalize('NFKD').replace(/\p{Diacritic}/gu,'').toLowerCase().includes(w))).map(([id])=>id);
    if(!topics.length)return{total:0,query,field,from:this.intelligence.mentors.from,results:[]};
    const args:(string|number)[]=[...topics];let clause='';if(field!=='all'){clause=' AND r.field=?';args.push(field);}
    const sql='SELECT t.person,count(DISTINCT t.work) matched FROM mentor_topic_work t'+(field==='all'?'':' JOIN people r ON r.id=t.person')+' WHERE t.topic IN ('+topics.map(()=>'?')+')'+clause+' GROUP BY t.person';
    const ranked=this.rows('WITH matches AS MATERIALIZED ('+sql+'), ranked AS MATERIALIZED (SELECT matches.*,m.latest,m.works,count(*) OVER() total FROM matches JOIN mentors m ON m.person=matches.person ORDER BY matched DESC,m.latest DESC,person LIMIT ?) SELECT ranked.*,r.body FROM ranked JOIN people r ON r.id=ranked.person ORDER BY matched DESC,latest DESC,person',[...args,limit]);
    return{query,field,from:this.intelligence.mentors.from,total:ranked[0]?.total as number ?? 0,results:ranked.map(row=>{
      const r=JSON.parse(row.body as string) as Researcher;
      const records=this.rows('SELECT DISTINCT t.work FROM mentor_topic_work t INDEXED BY mentor_person_work JOIN publications p ON p.id=t.work WHERE t.person=? AND t.topic IN ('+topics.map(()=>'?')+') ORDER BY p.date DESC,t.work',[r.id,...topics]).map(x=>x.work as string);
      const ts=this.rows('SELECT DISTINCT t.topic FROM mentor_topic_work t INDEXED BY mentor_person_work WHERE t.person=? AND t.topic IN ('+topics.map(()=>'?')+') ORDER BY t.topic LIMIT 8',[r.id,...topics]).map(x=>x.topic as string);
      return {person:{id:r.id,name:r.name,field:r.group,publications:r.publications.length,affiliation:r.affiliation},latestVu:row.latest as string,vuWorks:row.works as number,matchedWorks:records.length,matchedTopics:ts,papers:records};
    })};
  }
  engine():Engine{return{overview:this.intelligence,mentors:(q,f,l)=>this.mentors(q,f,l)};}
}
