import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {publicResearcher,samePrintedName} from '../src/lib/genome/identity.ts';
import {loadCorpus} from '../src/lib/genome/corpus.ts';
import {SNAPSHOT} from '../src/lib/genome/active.ts';

const c=SNAPSHOT.startsWith('corpus-')?await loadCorpus():null;
test('public researcher boundary excludes raw fields and never certifies identity',()=>{
 const value=publicResearcher({id:'A_TEST_ONLY',name:'TEST DOUBLE',names:[],affiliation:'unknown',group:'unclassified',publications:[],institutions:[],orcids:[],connections:0,strength:0,email:'TEST_ONLY',abstract:'TEST_ONLY',raw_author:{private:'TEST_ONLY'}});
 assert.equal(value.identityReview,'unverified');assert.ok(!('email' in value)&&!('abstract' in value)&&!('raw_author' in value));
 assert.equal(publicResearcher(value,true).identityReview,'reported-orcid-conflict');
 assert.equal(samePrintedName('TEST Name','test-name'),true);assert.equal(samePrintedName('TEST One','TEST Two'),false);
});
test('real identity conflicts remain searchable and receive explicit profile warnings',{skip:!c},()=>{
 const id=c.db.prepare('SELECT id FROM people WHERE flagged=1 LIMIT 1').get().id;
 assert.equal(c.search(id)[0].identityReview,'reported-orcid-conflict');
 assert.equal(c.profile(id).researchers.find(r=>r.id===id).identityReview,'reported-orcid-conflict');
 assert.equal(c.atlas.geography.locations.length,4);
 assert.ok(!c.atlas.geography.attribution.some(x=>/OpenStreetMap|Melbourne/.test(x.name)));
 assert.ok(c.atlas.geography.attribution.some(x=>x.terms.includes('CC BY 4.0')));
});
test('full-corpus weighted scores, primary denominators and connector balance independently reconcile',{skip:!c},()=>{
 const count=c.db.prepare("SELECT count(*) n FROM people WHERE affiliation='vu' AND field!='unclassified' AND flagged=0").get().n;
 const frequencies=new Map(c.db.prepare("SELECT t.topic,count(*) n FROM person_topic t JOIN people p ON p.id=t.person WHERE p.affiliation='vu' AND p.field!='unclassified' AND p.flagged=0 GROUP BY t.topic").all().map(r=>[r.topic,r.n]));
 const topics=id=>new Set(c.db.prepare('SELECT topic FROM person_topic WHERE person=?').all(id).map(r=>r.topic));
 const weight=t=>1+Math.log((count+1)/(frequencies.get(t)+1));
 for(const pair of [...c.intelligence.connections,...c.intelligence.similar]){
  const a=topics(pair.a.id),b=topics(pair.b.id),shared=[...a].filter(t=>b.has(t));
  assert.deepEqual([...pair.shared].sort(),shared.sort());
  const score=shared.reduce((n,t)=>n+weight(t),0)/[...new Set([...a,...b])].reduce((n,t)=>n+weight(t),0);
  assert.ok(Math.abs(pair.score-score)<1e-12);
 }
 for(const row of c.intelligence.connectors){
  const groups=c.db.prepare("SELECT p.field,count(*) n FROM (SELECT b id FROM links WHERE a=? UNION ALL SELECT a id FROM links WHERE b=?) n JOIN people p ON p.id=n.id WHERE p.flagged=0 AND p.field!='unclassified' GROUP BY p.field").all(row.person.id,row.person.id);
  const degree=groups.reduce((n,r)=>n+r.n,0),balance=1-groups.reduce((n,r)=>n+(r.n/degree)**2,0);
  assert.equal(degree,row.degree);assert.ok(Math.abs(row.balance-balance)<1e-12);assert.ok(Math.abs(row.score-balance*Math.log1p(degree))<1e-12);
  assert.equal(c.db.prepare('SELECT count(*) n FROM bylines a JOIN bylines b ON b.work=a.work WHERE a.person=? AND b.person=?').get(row.a.id,row.b.id).n,0);
 }
 for(const field of c.intelligence.concentrations.fields){
  const n=c.db.prepare('SELECT count(*) n FROM publications WHERE eligible=1 AND field=?').get(field.id).n;
  assert.equal(field.count,n);assert.equal(field.share,n/c.coverage.corpus.eligible);
 }
 for(const country of c.intelligence.international.countries)assert.equal(country.share,country.count/c.coverage.corpus.eligible);
});
test('installed package inventory and public notices match the current lockfile',async()=>{
 const {createHash}=await import('node:crypto'),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 const inventory=JSON.parse(await readFile('docs/THIRD_PARTY_LICENSES.json','utf8'));
 assert.equal(inventory.lock_sha256,hash(await readFile('package-lock.json')));assert.equal(inventory.missing_license_declaration.length,0);
 assert.equal(inventory.public_notice_sha256,hash(await readFile('public/THIRD_PARTY_NOTICES.txt')));
 assert.equal(inventory.missing_notice_coverage.length,0);
 assert.equal(inventory.packages.filter(p=>p.supplemental_resolution).length,5);
 for(const [file,meta]of Object.entries(inventory.notice_files))assert.equal(meta.sha256,hash(await readFile(file)),file);
 assert.ok(inventory.license_counts['LGPL-3.0-or-later']>0&&inventory.license_counts['MPL-2.0']>0);
});
test('geographic permission register preserves scalar provenance and honest unresolved rights',async()=>{
 const {createHash}=await import('node:crypto');
 const rights=JSON.parse(await readFile('docs/compliance/coordinate-permissions.json','utf8'));
 assert.equal(rights.coordinate_reference_sha256,createHash('sha256').update(await readFile('data/reference/institution_locations.json')).digest('hex'));
 assert.equal(rights.records.flatMap(r=>r.institutions).length,7);
 assert.equal(rights.records.find(r=>r.provider.startsWith('GeoNames')).license,'CC-BY-4.0');
 assert.match(rights.records.find(r=>r.provider.includes('Melbourne')).status,/blocked/);
 assert.equal(rights.records.find(r=>r.provider.includes('Canada')).catalogue_license_id,'ca-ogl-lgo');
});
test('privacy contact reflects owner approval without inventing release or cleanup clearance',async()=>{
 const policy=JSON.parse(await readFile('docs/compliance/privacy-policy.json','utf8'));
 assert.equal(policy.public_contact,'rahmanmojebz@gmail.com');assert.equal(policy.public_contact_approved_on,'2026-12-18');assert.equal(policy.public_access_cleared,false);
 assert.equal(policy.automatic_deletion,false);assert.equal(policy.legal_deadline_overrides_targets,true);
 const plan=JSON.parse(await readFile('docs/COMPLIANCE_CLEANUP_PLAN.json','utf8'));
 assert.equal(plan.deletion_authorized,false);assert.equal(plan.safe_to_delete_files,0);
 assert.equal(plan.missing_known_references,0);
});
test('source work types distinguish notices from articles without claiming withdrawal status',{skip:!c},()=>{
 const ids=['W2340585336','W3006481978','W3164405505','W4234929312','W4389001793','W4403844143','W4404741238','W4413116642','W4415129497'];
 const result=c.evidence({kind:'ids',ids,limit:50});assert.equal(result.total,9);assert.ok(result.papers.every(p=>p.type==='retraction'));assert.ok(result.papers.every(p=>!('is_retracted' in p)));
 const ordinary=c.evidence({kind:'ids',ids:['W7238849658']});assert.equal(ordinary.papers[0].type,'book-chapter');assert.equal(ordinary.papers[0].future,true);
});
