import {freshness} from '@/lib/latest/data';
import {SNAPSHOT} from '@/lib/genome/active';
export const runtime='nodejs';
export async function GET(){
 if(!SNAPSHOT.startsWith('corpus-'))return Response.json({error:'Freshness status requires a corpus snapshot'},{status:503});
 try{return Response.json(await freshness(),{headers:{'Cache-Control':'no-store'}});}
 catch{return Response.json({error:'Snapshot freshness unavailable'},{status:503});}
}
