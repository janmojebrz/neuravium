import {latest,parseLatest} from '@/lib/latest/data';
import {SNAPSHOT} from '@/lib/genome/active';
export const runtime='nodejs';
export async function GET(request:Request){
 if(!SNAPSHOT.startsWith('corpus-'))return Response.json({error:'Latest research requires a corpus index'},{status:503});
 let query;
 try{query=parseLatest(new URL(request.url).searchParams);}catch{return Response.json({error:'Invalid publication query'},{status:400});}
 try{return Response.json(await latest(query),{headers:{'Cache-Control':'no-store'}});}
 catch(e){return Response.json({error:e instanceof Error&&e.message==='Invalid discipline'?'Invalid discipline':'Publication index unavailable; run python3 scripts/data/prepare_latest.py locally.'},{status:e instanceof Error&&e.message==='Invalid discipline'?400:503});}
}
