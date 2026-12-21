// Real production HTTP paths and this server process's memory; no external requests.
import next from 'next';
import {createServer} from 'node:http';
import {performance} from 'node:perf_hooks';
const app=next({dev:false,hostname:'127.0.0.1',port:0});await app.prepare();
const server=createServer(app.getRequestHandler());await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const root=`http://127.0.0.1:${server.address().port}`,samples={};let snapshot;
async function measure(name,path,options,n=1){const times=[];let size,status;for(let i=0;i<n;i++){
 const start=performance.now(),r=await fetch(root+path,options),body=await r.text();status=r.status;size=Buffer.byteLength(body);if(status!==200)throw new Error(name+' HTTP '+status);times.push(performance.now()-start);
 if(name==='initial view')snapshot=JSON.parse(body).data.snapshot;
}times.sort((a,b)=>a-b);samples[name]={p50ms:times[Math.floor((n-1)*.5)],p95ms:times[Math.floor((n-1)*.95)],maxMs:times.at(-1),responseBytes:size,status};}
try{
 await measure('initial view','/api/genome/view?limit=240');
 await measure('800 view','/api/genome/view?limit=800');
 await measure('name search','/api/genome/search?q=Bennett%20Landman',undefined,20);
 await measure('common prefix','/api/genome/search?q=Li',undefined,20);
 await measure('largest profile','/api/genome/profile/A5088359901');
 await measure('mentor broad','/api/intelligence?mode=mentors&q=and');
 await measure('atlas','/api/observatory');await measure('intelligence','/api/intelligence');
 await measure('international evidence','/api/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'international',limit:5})});
 console.log(JSON.stringify({snapshot,node:process.version,samples,memory:process.memoryUsage(),maxRssBytes:process.resourceUsage().maxRSS*1024},null,2));
}finally{await new Promise(resolve=>server.close(resolve));await app.close();}
