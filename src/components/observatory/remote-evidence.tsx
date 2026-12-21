"use client";
import { useEffect, useState } from 'react';
import type { AtlasPaper } from '@/lib/observatory/types';
import type { EvidenceQuery } from '@/lib/genome/corpus';
import { PaperList } from './evidence';
export function useEvidenceCount(enabled:boolean,query:EvidenceQuery){
 const key=JSON.stringify(query),[result,setResult]=useState<{key:string;total:number}|null>(null);
 useEffect(()=>{
  if(!enabled)return;const abort=new AbortController();
  fetch('/api/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...JSON.parse(key),limit:0}),signal:abort.signal}).then(async r=>{if(!r.ok)throw new Error();const data=await r.json();setResult({key,total:data.total});}).catch(()=>{});
  return()=>abort.abort();
 },[enabled,key]);
 return result?.key===key?result.total:null;
}
export function RemotePaperList({query,limit=5}:{query:EvidenceQuery;limit?:number}){
 const key=JSON.stringify(query),[page,setPage]=useState<{key:string;papers:AtlasPaper[];total:number}|null>(null),[offset,setOffset]=useState({key:"",n:0}),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 const current=page?.key===key?page:null;
 useEffect(()=>{
  const abort=new AbortController();const start=offset.key===key?offset.n:0;
  fetch('/api/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...JSON.parse(key),offset:start,limit:start?50:limit}),signal:abort.signal}).then(async r=>{
   if(!r.ok)throw new Error();const value=await r.json();
   if(!abort.signal.aborted){setPage(previous=>({key,total:value.total,papers:start&&previous?.key===key?[...previous.papers,...value.papers]:value.papers}));setError('');}
  }).catch(e=>{if(e.name!=='AbortError')setError('Publication evidence could not be loaded.');});
  return()=>abort.abort();
 // Page contents are the result, not a fetch dependency.
 },[key,offset.key,offset.n,limit,attempt]);
 return <>{error&&<p role="alert">{error} <button className="subtle-action" onClick={()=>setAttempt(n=>n+1)}>Retry evidence</button></p>}{!current&&!error&&<p role="status">Loading source publications…</p>}{current&&<><PaperList key={key+':'+current.papers.length} papers={current.papers} limit={current.papers.length}/>{current.papers.length<current.total&&<button className="subtle-action" onClick={()=>setOffset({key,n:current.papers.length})}>Show next {Math.min(50,current.total-current.papers.length)} publications</button>}</>}</>;
}
