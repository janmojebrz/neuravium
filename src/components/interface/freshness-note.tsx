'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import type {Freshness} from '@/lib/latest/types';

// Loaded only when a user opens coverage; no timer or camera-loop work.
export function FreshnessNote(){
 const [status,setStatus]=useState<Freshness|null>(null);
 useEffect(()=>{const abort=new AbortController();fetch('/api/freshness',{signal:abort.signal}).then(r=>r.ok?r.json():null).then(setStatus).catch(()=>{});return()=>abort.abort();},[]);
 return <section><h3>Dataset freshness</h3><p>{status?<>Last successful snapshot: {status.lastSuccessfulUpdate.slice(0,10)}.<br/>Source collection ended {status.sourceCollectedAt.slice(0,10)}. Weekly scheduling is not enabled.<br/>{status.updateState==='not_started'?'No incremental update has run.':`Update status: ${status.updateState.replaceAll('_',' ')}.`}</>:'Freshness details are available in Latest research.'}</p><p><Link href="/latest">Latest research & update coverage</Link></p></section>;
}
