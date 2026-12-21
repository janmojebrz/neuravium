import {LatestResearch} from '@/components/latest/latest';
import {latest} from '@/lib/latest/data';
import {loadCorpus} from '@/lib/genome/corpus';
import Link from 'next/link';
import {SNAPSHOT} from '@/lib/genome/active';
export const metadata={title:'Latest research | Neuravium'};
export const dynamic='force-dynamic';
export default async function Latest(){
 if(!SNAPSHOT.startsWith('corpus-'))return <main className="vandy-ui" style={{padding:40,minHeight:'100svh'}}><h1>Latest research</h1><p>The recovery sample is active. This publication view requires the full-corpus index; the connectome and sample analyses remain available.</p><Link href="/">Return to the connectome</Link></main>;
 const [initial,corpus]=await Promise.all([latest({q:'',field:'all',days:90,order:'newest',offset:0,limit:25}),loadCorpus()]);
 return <LatestResearch initial={initial} groups={corpus.groups}/>;
}
