import { loadCorpus, type EvidenceQuery } from '@/lib/genome/corpus';
import { SNAPSHOT } from '@/lib/genome/active';
export const runtime='nodejs';
export async function POST(request:Request){
 if(!SNAPSHOT.startsWith('corpus-'))return Response.json({error:'Evidence paging requires a corpus projection'},{status:400});
 if(Number(request.headers.get('content-length')??0)>300000)return Response.json({error:'Request too large'},{status:413});
 try{
  const value=await request.json() as EvidenceQuery;
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid query');
  if(value.ids&&(!Array.isArray(value.ids)||value.ids.length>10000||value.ids.some(id=>typeof id!=='string'||!/^W\d+$/.test(id))))throw new Error('Invalid IDs');
  if(value.limit!==undefined&&(!Number.isInteger(value.limit)||value.limit<0||value.limit>50))throw new Error('Invalid page size');
  if(value.offset!==undefined&&(!Number.isInteger(value.offset)||value.offset<0))throw new Error('Invalid offset');
  return Response.json((await loadCorpus()).evidence(value),{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Invalid evidence query'},{status:400});}
}
