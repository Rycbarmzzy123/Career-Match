/** Offline dated minimal-fact import. Never fetch, write the live store, or renew an old source's timestamps. */
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import {resolve,join,sep} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {licensedFeeds,type FeedBinding} from '../src/lib/server/licensed-policy';
import {readFeed,writeFeed,feedFile,type FeedSnapshot} from '../src/lib/server/licensed-store';
import {projectOfficial,type OfficialFact} from '../src/lib/server/official-facts';
import {dedupeLicensed,type LicensedJob} from '../src/lib/server/licensed-posts';
import {OSAPIENS_EXCLUDED_IDS} from '../src/lib/server/employer-json';
import {aldiLocationEvidence,MANNHEIM_POSTAL_EVIDENCE,MANNHEIM_VERIFIED_POSTCODES} from '../src/lib/mannheim-postal';
import {pilotCounts} from '../src/lib/pilot-cities';

const sourceIds={suedzucker:'suedzucker-mannheim',osapiens:'osapiens-mannheim',phoenix:'phoenix-mannheim',zi:'zi',roche:'roche',rnv:'rnv-mannheim','daimler-truck':'daimler-truck-mannheim','th-mannheim-bite':'th-mannheim-bite','dhbw-mannheim-bite':'dhbw-mannheim-bite'} as const;
type Adapter=keyof typeof sourceIds;
type PacketSource={id:string;checkedAt:string;dataSha256:string;jobs:Record<string,any>[];freshnessAgingBasisUtc?:string;[key:string]:any};
type ImportFact=OfficialFact&{postalCode?:string;rawState?:string;cityEvidenceUrl?:string};
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const clean=(v:unknown,max=500)=>typeof v==='string'?v.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,max):'';
const country=(v:unknown)=>/^(?:de|deu|Deutschland|Germany)$/i.test(clean(v))?'DE':clean(v);
const isExpiry=(value:unknown)=>{if(value===undefined||value===null||value==='')return null;assert.ok(typeof value==='string'&&Number.isFinite(Date.parse(value)),'Unreadable actual source expiry');return value as string;};
function category(title:string,fallback:unknown){
 if(/arbeitnehmerüberlassung|staffing|zeitarbeit/i.test(title))return'staffing';
 if(/duale[snmr]?\s+stud(?:ium|ien)|dual[ -]stud/i.test(title))return'dual_study';
 if(/ausbildung|auszubild|apprentice|abiturientenprogramm/i.test(title))return'apprenticeship';
 if(/werkstudent|working student|studentische|studentenjob/i.test(title))return'student';
 if(/praktik|internship/i.test(title))return'internship';
 const value=clean(fallback);return['employment','apprenticeship','dual_study','student','internship','staffing'].includes(value)?value:'employment';
}
const knownPool=(title:string)=>/initiativbewerbung|\btalent[ -]?pool\b|unsolicited application|expression of interest|ehrenamt|freiwilligendienst|\b(?:FSJ|BFD)\b/i.test(title);
function safeLocations(raw:Record<string,any>){return Array.isArray(raw.locations)?raw.locations.map((v:any)=>typeof v==='string'?{text:clean(v)}:{city:clean(v.city),country:clean(v.country),postalCode:clean(v.postalCode),streetAddress:clean(v.streetAddress)}):[];}
function sidecar(source:PacketSource){return(source.multiLocationJobs??[]).map((v:Record<string,any>)=>({sourceId:clean(v.sourceId??v.id),title:clean(v.title,240),sourceUrl:clean(v.sourceUrl,1800),locations:safeLocations(v),reason:'Source-reported genuine multi-location; excluded from strict city and match import'}));}
function makeFact(adapter:Adapter,raw:Record<string,any>,feed:FeedBinding):ImportFact|null{
 const title=clean(raw.title,240),sourceId=clean(adapter==='osapiens'?raw.jobId:raw.sourceId??raw.id,160),sourceUrl=clean(raw.sourceUrl,1800);
 if(!title||!sourceId||!sourceUrl||knownPool(title)||raw.multiLocation===true||raw.countsTowardStrictCity===false)return null;
 const fact:ImportFact={sourceId,title,sourceUrl,location:'Mannheim',jobCategory:category(title,raw.jobKind??raw.category),workMode:'unknown',employer:clean(raw.employer??raw.company??feed.label,160)};
 if(adapter==='suedzucker'||adapter==='phoenix'||adapter==='zi'||adapter==='daimler-truck'){
  if(raw.city!=='Mannheim'||!Array.isArray(raw.locations)||!raw.locations.length||!raw.locations.every((v:any)=>v.city==='Mannheim'&&country(v.country)==='DE'&&/^\d{5}$/.test(clean(v.postalCode))))return null;
  fact.postalCode=clean(raw.locations[0].postalCode);fact.location=`${fact.postalCode} Mannheim`;fact.street=[...new Set<string>(raw.locations.map((v:any)=>clean(v.streetAddress)).filter(Boolean))].join('; ');
  fact.postingId=clean(raw.publicationId??raw.sourceId??raw.id,160);fact.contractType=clean(raw.contractType??raw.contractPeriod??raw.employmentType)||undefined;
  if(adapter==='daimler-truck'){fact.entryLevel=Array.isArray(raw.careerLevels)?raw.careerLevels.map((v:any)=>clean(v)).filter(Boolean).join(', '):undefined;fact.employmentArea=Array.isArray(raw.categories)?raw.categories.map((v:any)=>clean(v)).filter(Boolean).join(', '):undefined;}
  fact.expiresAt=isExpiry(raw.validThrough??raw.endDate);
 }else if(adapter==='osapiens'){
  if(raw.city!=='Mannheim'||!MANNHEIM_VERIFIED_POSTCODES.includes(clean(raw.postalCode) as typeof MANNHEIM_VERIFIED_POSTCODES[number])||!/^Baden-(?:Württemberg|Wuerttemberg)$/i.test(clean(raw.rawState))||raw.blockedBySpecificRobot===true)return null;
  const url=new URL(sourceUrl),uuid=/\/(?:[a-z]{2}\/)?postings\/([a-f0-9-]{36})\/?$/i.exec(url.pathname)?.[1]?.toLowerCase();if(!uuid||OSAPIENS_EXCLUDED_IDS.includes(uuid as typeof OSAPIENS_EXCLUDED_IDS[number]))return null;
  const mode=clean(raw.workplaceType).toLowerCase();if(mode==='remote')return null;fact.cityEvidenceUrl=MANNHEIM_POSTAL_EVIDENCE;
  fact.postingId=clean(raw.sourceId);fact.postalCode=clean(raw.postalCode);fact.location=`${fact.postalCode} Mannheim`;fact.street=clean(raw.street);fact.rawState=clean(raw.rawState);fact.contractType=clean(raw.employmentType)||undefined;fact.expiresAt=isExpiry(raw.deadline);fact.workMode=mode==='hybrid'?'hybrid':'unknown';if(['onsite','on-site','vor ort'].includes(mode))fact.explicitWorkMode='onsite';
 }else if(adapter==='th-mannheim-bite'||adapter==='dhbw-mannheim-bite'){
  if(raw.city!=='Mannheim'||country(raw.country)!=='DE'||!/^\d{5}$/.test(clean(raw.postalCode))||adapter==='dhbw-mannheim-bite'&&raw.rawWorkplaceCode!=='06_mannheim')return null;
  fact.postalCode=clean(raw.postalCode);fact.location=`${fact.postalCode} Mannheim`;fact.street=clean(raw.streetAddress);fact.postingId=new URL(sourceUrl).pathname.split('/').at(-1);fact.contractType=Array.isArray(raw.employmentType)?raw.employmentType.map((v:any)=>clean(v)).filter(Boolean).join(', '):clean(raw.employmentType)||undefined;fact.department=clean(raw.department)||undefined;fact.employmentArea=clean(raw.category)||undefined;fact.expiresAt=isExpiry(raw.validThrough);
 }else if(adapter==='roche'){
  if(raw.city!=='Mannheim'||!Array.isArray(raw.locations)||!raw.locations.length||!raw.locations.every((v:any)=>typeof v==='string'&&/^Mannheim,\s*Baden-Wurttemberg,\s*Germany$/i.test(v.trim())))return null;
  fact.location='Mannheim, Germany';fact.contractType=clean(raw.employmentType)||undefined;fact.expiresAt=isExpiry(raw.validThrough);
 }else if(adapter==='rnv'){
  if(raw.city!=='Mannheim')return null;fact.expiresAt=isExpiry(raw.validThrough);fact.contractType=clean(raw.employmentType??raw.contractType)||undefined;
 }
 return fact;
}
function prefer(a:Record<string,any>,b:Record<string,any>){const lang=(r:Record<string,any>)=>clean(r.language)||new URL(r.sourceUrl).pathname.split('/')[1];const rank=(s:string)=>s==='de'?0:s==='en'?1:2;return rank(lang(a))-rank(lang(b))||String(a.publicationId??a.sourceId??a.id).localeCompare(String(b.publicationId??b.sourceId??b.id),'en',{numeric:true});}

async function main(){
 const web=resolve('.'),project=resolve('..'),configured=process.env.CAREERMATCH_PUBLIC_FEED_STORE;assert.ok(configured,'Explicit staging CAREERMATCH_PUBLIC_FEED_STORE is required');
 const store=resolve(configured),live=resolve('.public-jobs');assert.ok(store.startsWith(web+sep)&&store!==live&&!store.startsWith(live+sep),'Importer must use a separate store inside web');await mkdir(store,{recursive:true});assert.ok((await realpath(store)).startsWith((await realpath(web))+sep)&&await realpath(store)!==await realpath(live),'Physical staging store must not be the live store');
 const sourcePath=resolve(process.argv.slice(2).find(v=>!v.startsWith('--'))??'../evidence/data/MANNHEIM-SUPPLY_2026-11-01/SOURCES.json'),bytes=await readFile(sourcePath,'utf8'),packet=JSON.parse(bytes),apply=process.argv.includes('--apply'),now=Date.now();
 const bindings=licensedFeeds().feeds,newIds=new Set(Object.keys(sourceIds).map(a=>`official:${a}:mannheim`)),oldBindings=bindings.filter(f=>!newIds.has(f.id)),protectedFiles=new Map<string,Buffer>();
 for(const f of oldBindings)protectedFiles.set(f.id,await readFile(feedFile(f)));
 const plans:{feed:FeedBinding;state:FeedSnapshot;note:Record<string,any>}[]=[];
 for(const adapter of Object.keys(sourceIds) as Adapter[]){
  const feed=bindings.find(f=>f.id===`official:${adapter}:mannheim`);assert.ok(feed?.enabled&&feed.adapter===adapter&&feed.provider==='official_html','Missing staged binding '+adapter);
  const source:PacketSource=packet.sources.find((s:PacketSource)=>s.id===sourceIds[adapter]);assert.ok(Array.isArray(source?.jobs),'Missing dated rows '+adapter);assert.equal(hash(source.jobs),source.dataSha256,'Source row hash mismatch '+adapter);assert.ok(Number.isFinite(Date.parse(source.checkedAt))&&Date.parse(source.checkedAt)<=now,'Actual source timestamp required '+adapter);
  const basis=source.freshnessAgingBasisUtc??source.checkedAt;assert.ok(Number.isFinite(Date.parse(basis))&&Date.parse(basis)<=Date.parse(source.checkedAt),'Invalid original freshness basis '+adapter);
  const report:Record<string,any>={adapter,feed_id:feed.id,source_id:source.id,source_checked_at:source.checkedAt,freshness_basis_at:source.freshnessAgingBasisUtc??null,source_rows_sha256:source.dataSha256,raw_publications:source.jobs.length,expired:[],excluded:[],publication_groups:[],multi_location:sidecar(source),evergreen_review:[]};
  const candidates=new Map<string,Record<string,any>[]>();
  for(const raw of source.jobs){const id=clean(adapter==='osapiens'?raw.jobId:raw.sourceId??raw.id,160);if(adapter==='osapiens'&&raw.evergreenHint===true)report.evergreen_review.push({openingId:id,publicationId:clean(raw.sourceId),decision:'Retained; source-derived hint does not establish talent-pool status'});const list=candidates.get(id)??[];list.push(raw);candidates.set(id,list);}
  const projected:LicensedJob[]=[];
  for(const [id,group] of candidates){
   group.sort(prefer);if(group.length>1)report.publication_groups.push({openingId:id,selectedPublication:String(group[0].publicationId??group[0].sourceId??group[0].id),publications:group.map(r=>String(r.publicationId??r.sourceId??r.id)),rule:'German then English then other; lowest numeric publication ID within language'});
   let selected:LicensedJob|null=null;
   for(const raw of group){const fact=makeFact(adapter,raw,feed);if(!fact){report.excluded.push({openingId:id,publicationId:String(raw.publicationId??raw.sourceId??raw.id),reason:'Explicit scope/robot/remote/non-vacancy exclusion'});continue;}if(fact.expiresAt&&Date.parse(fact.expiresAt)<=now){report.expired.push({openingId:id,expires_at:fact.expiresAt});continue;}const job=projectOfficial(feed,fact,source.checkedAt);assert.ok(job,'Valid packet row rejected by shared projection '+adapter+' '+id);selected={...job,...(source.freshnessAgingBasisUtc?{freshness_basis_at:source.freshnessAgingBasisUtc}:{})};break;}
   if(selected)projected.push(selected);
  }
  const unique=dedupeLicensed(projected);assert.equal(unique.jobs.length,projected.length,'Unexpected cross-opening identity collision '+adapter);
  const stale=now-Date.parse(basis)>=feed.max_without_success_seconds*1000,complete=adapter!=='roche'&&source.partial!==true&&!(Array.isArray(source.unresolved)&&source.unresolved.length);
  const state:FeedSnapshot={version:1,feed_id:feed.id,policy_record_sha256:feed.policy_record_sha256,checked_at:source.checkedAt,last_success_at:source.checkedAt,complete,status:stale?'unavailable':complete?'current':'partial',http_status:200,next_check_at:new Date(Date.parse(source.checkedAt)+feed.refresh_seconds*1000).toISOString(),requests:0,received:source.jobs.length,duplicates:source.jobs.length-candidates.size,invalid:report.excluded.length,jobs:stale?[]:unique.jobs};
  report.imported_jobs=state.jobs.length;report.distinct_openings=candidates.size;report.stale_source_excluded=stale;report.complete=complete;report.pilots=pilotCounts(state.jobs);if(adapter==='phoenix')report.deferred_source_excluded=(source.excluded??[]).map((v:any)=>({openingId:clean(v.id??v.sourceId),title:clean(v.title,240),reason:'Source-excluded candidate type needs ordinary source update review; not newly classified as talent pool'}));
  const prior=await readFeed(feed);if(prior&&Date.parse(prior.checked_at)>Date.parse(source.checkedAt)){report.action='RETAIN_NEWER_STAGED_SNAPSHOT';report.retained_newer_checked_at=prior.checked_at;plans.push({feed,state:prior,note:report});}else{report.action='IMPORT_DATED_PACKET';plans.push({feed,state,note:report});}
 }
 const aldi=oldBindings.find(f=>f.adapter==='aldi');assert.ok(aldi,'Existing ALDI binding required');const originalAl=await readFeed(aldi);assert.ok(originalAl,'Existing ALDI snapshot required');const enriched={...originalAl,jobs:originalAl.jobs.map(j=>({...j,...aldiLocationEvidence(j.location??'')}))};
 const strip=(j:LicensedJob)=>{const {raw_admin1,postal_code,admin1_conflict,city_evidence_url,...rest}=j;return rest;};assert.deepEqual(enriched.jobs.map(strip),originalAl.jobs.map(strip));assert.equal(enriched.checked_at,originalAl.checked_at);assert.equal(enriched.last_success_at,originalAl.last_success_at);assert.equal(enriched.next_check_at,originalAl.next_check_at);
 if(apply){for(const plan of plans)if(plan.note.action==='IMPORT_DATED_PACKET')await writeFeed(plan.feed,plan.state);await writeFeed(aldi,enriched);}
 for(const f of oldBindings.filter(f=>f.id!==aldi.id))assert.ok((await readFile(feedFile(f))).equals(protectedFiles.get(f.id)!),'Old source bytes changed '+f.id);
 const dir=join(project,'evidence/engineering/MANNHEIM-002_2026-11-02');await mkdir(dir,{recursive:true});
 const note={at:new Date().toISOString(),mode:apply?'APPLIED':'DRY_RUN',source_file:sourcePath,source_packet_sha256:createHash('sha256').update(bytes).digest('hex'),source_manifest_updated_at:packet.checkedAt,manifest_time_used_to_renew_rows:false,new_source_requests:0,store,live_store_written:false,old_source_dates_changed:false,old_sources_protected:oldBindings.length,aldi:{rows:originalAl.jobs.length,city_corroborated:enriched.jobs.filter(j=>!!j.city_evidence_url).length,state_conflicts_preserved:enriched.jobs.filter(j=>j.admin1_conflict===true).length,checked_at_unchanged:originalAl.checked_at,metadata_only_change:true},sources:plans.map(p=>p.note),imported_new_jobs:plans.reduce((n,p)=>n+p.state.jobs.length,0),multi_city_only_in_this_sidecar:true,phoenix_note:'Only the 39 evidenced jobs[] rows are imported. Three source-excluded Corporate Strategic Initiatives candidates await ordinary source update/type review; they are not counted or declared talent pools here.'};
 await writeFile(join(dir,'IMPORT_NOTE.json'),JSON.stringify(note,null,2)+'\n');console.log(JSON.stringify({mode:note.mode,new_sources:plans.length,imported_new_jobs:note.imported_new_jobs,aldi:note.aldi,sources:plans.map(p=>({id:p.feed.id,jobs:p.state.jobs.length,expired:p.note.expired.length,complete:p.state.complete,action:p.note.action})),new_source_requests:0}));
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Increment import failed');process.exitCode=1;});
