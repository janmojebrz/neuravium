'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {ProductHeader,ViewHeading} from '@/components/interface/chrome';
import {Icon} from '@/components/genome/icons';
import {fieldColor} from '@/lib/genome/connectome';
import {workTypeLabel} from '@/lib/genome/publication';
import type {Group} from '@/lib/genome/types';
import type {LatestQuery,LatestResult} from '@/lib/latest/types';
import styles from './latest.module.css';

const stamp=(value:string|null)=>value?new Date(value.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}):'Not retained in this snapshot';
const fmt=(n:number)=>n.toLocaleString('en-US');
const stateLabel:Record<string,string>={not_started:'No incremental run yet',awaiting_free_key:'Waiting for a free API key',collecting:'Discovery in progress',collected:'Collected; awaiting validation',needs_review:'Reconciliation required',building:'Preparing candidate',candidate_ready:'Candidate ready; not activated',failed_checkpoint_preserved:'Run stopped; checkpoint preserved',interrupted_checkpoint_preserved:'Interrupted; checkpoint preserved',starting:'Preparing update',activated_locally:'Bounded window updated',restart_required:'Local dataset switched; restart required',exclusion_approval_required:'Source exclusion awaiting approval'};
const safeDoi=(doi:string|null)=>doi?.startsWith('https://doi.org/')?doi:null;

export function LatestResearch({initial,groups}:{initial:LatestResult;groups:Group[]}){
 const [query,setQuery]=useState<LatestQuery>(initial.query),[draft,setDraft]=useState(''),[result,setResult]=useState(initial);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0),[coverageOpen,setCoverageOpen]=useState(false);
 const firstRequest=useRef(true);
 useEffect(()=>{const t=setTimeout(()=>setQuery(q=>({...q,q:draft,offset:0})),250);return()=>clearTimeout(t);},[draft]);
 useEffect(()=>{
  if(firstRequest.current){firstRequest.current=false;if(JSON.stringify(query)===JSON.stringify(initial.query)&&retry===0)return;}
  const abort=new AbortController();
  const timer=setTimeout(()=>{setBusy(true);setError('');},0);
  const params=new URLSearchParams(Object.entries(query).map(([k,v])=>[k,String(v)]));
  fetch('/api/latest?'+params,{signal:abort.signal}).then(async r=>{
   if(!r.ok)throw new Error('Publication search is unavailable. Retry or ask the maintainer to prepare the local publication index.');
   const next=await r.json() as LatestResult;
   if(next.snapshot!==initial.snapshot)throw new Error('The dataset changed. Reload to use the new snapshot.');
   setResult(next);setBusy(false);
  }).catch(e=>{if(e.name!=='AbortError'){setError(e.message);setBusy(false);}});
  return()=>{clearTimeout(timer);abort.abort();};
 },[query,retry,initial]);
 useEffect(()=>{
  const key=(e:KeyboardEvent)=>{
   if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();document.getElementById('publication-search')?.focus();}
   if(e.key==='Escape')setCoverageOpen(false);
  };window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
 },[]);
 function change(values:Partial<LatestQuery>){setQuery(q=>({...q,...values,offset:0}));}
 function resetFilters(){setDraft('');setQuery({...initial.query,q:'',field:'all',days:90,order:'newest',offset:0});document.getElementById('publication-search')?.focus();}
 const f=result.freshness;
 return <main className={`vandy-ui ${styles.app}`} data-interface="workbench">
  <ProductHeader active="latest" publications={f.accepted} corpus coverageOpen={coverageOpen} onCoverage={()=>setCoverageOpen(v=>!v)}/>
  <button className={styles.quickSearch} aria-label="Search publication titles, researchers and topics" onClick={()=>document.getElementById('publication-search')?.focus()} title="Search publication titles, researchers and topics"><Icon name="search" size={18}/><span>Search publications, researchers or topics</span><kbd>⌘ K</kbd></button>
  <section className={styles.content}>
   <ViewHeading title="Latest research" description="Published research, grounded in the indexed source record."/>
   <div className={styles.freshness}><span className={styles.statusDot}/><span>{f.reviewRequired?'Candidate prepared':'Last dataset update'} <strong>{stamp(f.lastSuccessfulUpdate)}</strong></span><span>Source collection ended <strong>{stamp(f.sourceCollectedAt)}</strong></span><button onClick={()=>setCoverageOpen(true)}>{stateLabel[f.updateState]??'Update status'} <Icon name="info" size={15}/></button></div>
   {f.reviewRequired&&<p className={styles.review} role="status">Review candidate · not activated. Source affiliation exclusions require approval. The previous active dataset is preserved.</p>}
   <div className={styles.tools}>
    <label className={styles.search}><Icon name="search" size={19}/><span className={styles.srOnly}>Search publications, researcher names or topics</span><input id="publication-search" value={draft} maxLength={128} onChange={e=>setDraft(e.target.value)} placeholder="Search titles, researchers or topics"/><kbd>⌘ K</kbd></label>
    <label>Discipline<select aria-label="Publication discipline" value={query.field} onChange={e=>change({field:e.target.value})}><option value="all">All disciplines</option>{groups.filter(g=>g.count>0).map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
    <label>Published within<select aria-label="Publication period" value={query.days} onChange={e=>change({days:Number(e.target.value)})}><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="365">One year</option><option value="0">All indexed history</option></select></label>
    <label>Order<select aria-label="Publication order" value={query.order} onChange={e=>change({order:e.target.value as LatestQuery['order']})}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
   </div>
   <div className={styles.summary} role="status" aria-live="polite"><span>{busy?'Searching local publication records…':<><strong>{fmt(result.total)}</strong> matching publications</>}</span><span>Through {f.through} · future and quarantined records excluded</span>{(query.q||query.field!=='all'||query.days!==90||query.order!=='newest')&&<button className={styles.reset} onClick={resetFilters}>Reset filters</button>}</div>
   <p className={styles.note}>Publication date is when the work was published, not when OpenAlex indexed it. Periods end at this snapshot’s as-of date. VU affiliations are historical byline evidence; VUMC is distinct.</p>
   <div className={styles.affiliationLegend} role="group" aria-label="Publication affiliation legend"><span><i className={styles.vu}/>VU byline</span><span><i className={styles.vumc}/>VUMC without VU</span><span><i className={styles.external}/>External</span><span><i className={styles.unknown}/>Unresolved</span></div>
   {error?<div role="alert" className={styles.empty}>{error}<button onClick={()=>setRetry(v=>v+1)}>Retry search</button></div>:<div aria-busy={busy} className={busy?styles.pending:undefined}>
    {!result.papers.length?<div className={styles.empty}>No publications match these filters. Try a broader date range, discipline or shorter search.</div>:<ol className={styles.papers}>{result.papers.map(p=><li key={p.id}>
     <time dateTime={p.date} className={styles.date}>{stamp(p.date)}</time>
     <article><div className={styles.paperMeta}><span style={{color:fieldColor(p.field)}}><i style={{background:fieldColor(p.field)}}/>{p.discipline}</span>{p.type&&<span>{workTypeLabel(p.type)}</span>}<span>{p.id}</span></div>
      <h2><a href={safeDoi(p.doi)??`https://openalex.org/${p.id}`} target="_blank" rel="noreferrer">{p.title??'Title unavailable'} <Icon name="external" size={15}/></a></h2>
      <div className={styles.authors}>{p.authors.map(a=><Link key={a.id} href={`/?researcher=${a.id}`} title={`${a.affiliation==='vu'?'VU byline observed':a.affiliation==='vumc'?'VUMC without observed VU':a.affiliation==='external'?'External collaborator':'Unresolved affiliation'}; current appointment unverified`}><i className={a.affiliation==='vu'?styles.vu:a.affiliation==='vumc'?styles.vumc:a.affiliation==='unknown'?styles.unknown:styles.external}/>{a.name}</Link>)}{p.authorCount>p.authors.length&&<a href={`https://openalex.org/${p.id}`} target="_blank" rel="noreferrer">+{fmt(p.authorCount-p.authors.length)} source IDs</a>}</div>
      <details className={styles.provenance}><summary>Dates & source evidence</summary><dl><div><dt>Publication date</dt><dd>{stamp(p.date)}</dd></div><div><dt>First indexed by OpenAlex</dt><dd>{stamp(p.indexedAt)}</dd></div><div><dt>Source record last changed</dt><dd>{stamp(p.sourceUpdatedAt)}</dd></div><div><dt>First observed locally</dt><dd>{stamp(p.firstObservedAt)}</dd></div><div><dt>Verified in a bounded update</dt><dd>{stamp(p.verifiedAt)}</dd></div></dl><p>Unavailable timestamps are not inferred from publication or collection dates. Author identities and current appointments are unverified.</p><a href={`https://openalex.org/${p.id}`} target="_blank" rel="noreferrer">OpenAlex metadata <Icon name="external" size={13}/></a>{safeDoi(p.doi)&&<a href={safeDoi(p.doi)!} target="_blank" rel="noreferrer">Original DOI source <Icon name="external" size={13}/></a>}</details>
     </article>
    </li>)}</ol>}
   </div>}
   <div className={styles.pagination}><button disabled={busy||query.offset===0} onClick={()=>setQuery(q=>({...q,offset:Math.max(0,q.offset-q.limit)}))}>Previous</button><span>{result.total?`${fmt(query.offset+1)}–${fmt(Math.min(query.offset+query.limit,result.total))} of ${fmt(result.total)}`:'No results'}</span><button disabled={busy||query.offset+query.limit>=result.total||query.offset+query.limit>10000} onClick={()=>setQuery(q=>({...q,offset:q.offset+q.limit}))}>Next</button></div>
   <p className={styles.note}>{f.limitations} Weekly scheduling is not enabled. <Link href="/about">Data rights & corrections</Link></p>
  </section>
  <footer className={styles.footer}>Independent, unofficial project. Not affiliated with or endorsed by Vanderbilt University. <Link href="/about">Data rights & corrections</Link></footer>
  {coverageOpen&&<aside className={`panel ${styles.coverage}`} aria-label="Dataset freshness and coverage"><button className={styles.close} onClick={()=>setCoverageOpen(false)} aria-label="Close dataset coverage"><Icon name="close"/></button><h2>Freshness & coverage</h2><dl><div><dt>Last validated snapshot</dt><dd>{stamp(f.lastSuccessfulUpdate)}</dd></div><div><dt>Source collection ended</dt><dd>{stamp(f.sourceCollectedAt)}</dd></div><div><dt>Accepted publication records</dt><dd>{fmt(f.accepted)}</dd></div><div><dt>Eligible published records</dt><dd>{fmt(f.eligible)}</dd></div><div><dt>Indexed researcher IDs</dt><dd>{fmt(f.indexedResearchers)}</dd></div><div><dt>Quarantined / future-dated</dt><dd>{fmt(f.quarantined)} / {fmt(f.future)}</dd></div><div><dt>Historical date coverage</dt><dd>{f.from} – {f.through}</dd></div><div><dt>Update status</dt><dd>{stateLabel[f.updateState]}</dd></div><div><dt>Weekly schedule</dt><dd>Not enabled</dd></div></dl><p>{f.limitations}</p><p>Vanderbilt University and VUMC remain distinct. This is a source index, not a complete institutional bibliography or current faculty directory.</p><Link href="/about">Rights, privacy & corrections</Link></aside>}
 </main>;
}
