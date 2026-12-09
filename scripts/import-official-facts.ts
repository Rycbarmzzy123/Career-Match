/** Import source researcher's dated minimal facts; never advance their timestamps. */
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {licensedFeeds} from '../src/lib/server/licensed-policy';
import {projectOfficial,type OfficialFact} from '../src/lib/server/official-facts';
import {dedupeLicensed} from '../src/lib/server/licensed-posts';
import {writeFeed,readFeed,type FeedSnapshot} from '../src/lib/server/licensed-store';
import {pilotCounts} from '../src/lib/pilot-cities';
const ids={aldi:'aldi-sued-mannheim',rewe:'rewe-mannheim',mvv:'mvv',bilfinger:'bilfinger',awo:'awo-mannheim',bbt:'bbt-julia-lanz',dm:'dm-mannheim',lidl:'lidl-mannheim',rossmann:'rossmann-mannheim'} as const;
const category=(title:string,fallback='employment')=>/arbeitnehmerüberlassung|staffing/i.test(title)?'staffing':/duale[snmr]?\s+stud|dual[ -]stud/i.test(title)?'dual_study':/ausbildung|auszubild|abiturientenprogramm/i.test(title)?'apprenticeship':/werkstudent|studentenjob/i.test(title)?'student':/praktik/i.test(title)?'internship':['student','apprenticeship','internship','dual_study','staffing'].includes(fallback)?fallback:'employment';
async function main(){
 const file=resolve(process.argv[2]??'../evidence/data/MANNHEIM-SUPPLY_2026-11-01/SOURCES.json'),packet=JSON.parse(await readFile(file,'utf8'));
 const results=[];
 for(const feed of licensedFeeds().feeds.filter(f=>f.provider==='official_html')){
  const source=packet.sources.find((s:any)=>s.id===(feed.adapter==='successfactors'?feed.id.split(':')[1]+'-mannheim':ids[feed.adapter as keyof typeof ids]));assert.ok(Array.isArray(source?.jobs));
  const prior=await readFeed(feed),oldBatch=['bilfinger','awo','bbt'].includes(feed.adapter!);
  const checked=source.checkedAt??(oldBatch?'2026-11-01T16:52:22.128Z':prior?.checked_at??'2026-11-01T17:04:17.562Z');
  assert.ok(Number.isFinite(Date.parse(checked))&&Date.now()-Date.parse(checked)<172800000,'Actual per-source report/aging baseline must still be fresh');
  const timestampBasis=source.checkedAt?'source checkedAt':oldBatch?'Conservative start of the observed 1Nov acquisition window; exact per-source fetch time unavailable':'Preserved first-import timestamp; root packet time is not a refresh';
  const hash=createHash('sha256').update(JSON.stringify(source.jobs)).digest('hex');assert.equal(hash,source.dataSha256,'Dated source rows changed');
  const projected=[];let excluded=0;const reposts:unknown[]=[];
  for(const raw of source.jobs){
   let fact:OfficialFact|null=null;
   if(feed.adapter==='aldi'&&raw.cityMatch===true&&/^Mannheim,.*\b68\d{3}\b/.test(raw.location??''))fact={sourceId:raw.sourceId,title:raw.title,sourceUrl:raw.sourceUrl,location:raw.location,jobCategory:category(raw.title,raw.jobCategory),workMode:'unknown'};
   if(feed.adapter==='rewe'&&raw.cityMatch===true&&!raw.multiLocation){const match=String(raw.titleLocationText??'').match(/^(.*?)\s+(68\d{3})\s+(Mannheim(?:[-/][\w-]+)?)(?:\s|$)/);if(match)fact={sourceId:raw.sourceId,title:match[1],sourceUrl:raw.sourceUrl,location:`Mannheim, Germany, ${match[2]}`,jobCategory:category(match[1],raw.apprenticeship?'apprenticeship':'employment'),workMode:'unknown'};}
   if(feed.adapter==='mvv'&&Array.isArray(raw.locationIds)&&raw.locationIds.includes('12')&&raw.locationIds.every((v:string)=>['12','62','63'].includes(v))){const title=String(raw.title??'');fact={sourceId:raw.sourceId,title,sourceUrl:raw.sourceUrl,location:'Mannheim, Germany',jobCategory:/ausbildung|duales/i.test(title)?'apprenticeship':/werkstudent/i.test(title)?'student':/praktik/i.test(title)?'internship':'employment',workMode:raw.locationIds.some((v:string)=>['62','63'].includes(v))?'hybrid':'unknown'};}
   if(feed.adapter==='bilfinger'&&raw.countsTowardStrictCity===true&&raw.city==='Mannheim')fact={sourceId:raw.sourceId,title:raw.title,sourceUrl:raw.sourceUrl,location:'Mannheim',jobCategory:category(raw.title,raw.category),workMode:'unknown'};
   if(feed.adapter==='bbt'&&raw.countsTowardStrictCity===true&&raw.location==='Mannheim'&&!raw.multiLocation&&!raw.excluded)fact={sourceId:raw.sourceId,title:raw.title,sourceUrl:raw.sourceUrl,location:'Mannheim',jobCategory:category(raw.title,raw.category),workMode:'unknown'};
   if(feed.adapter==='awo'&&raw.countsTowardStrictCity===true&&/^68\d{3} Mannheim$/.test(raw.location)&&!raw.excludedVoluntary){
    if(String(raw.sourceId)==='168363'&&source.jobs.some((j:any)=>String(j.sourceId)==='186596'&&j.title===raw.title&&j.location===raw.location)){reposts.push({kept:'186596',combined:'168363',basis:'Supplied possible repost pair with identical title and location; conservatively counted once'});continue;}
    fact={sourceId:raw.sourceId,title:raw.title,sourceUrl:raw.sourceUrl,location:raw.location,jobCategory:String(raw.sourceId)==='186596'?'potential_repost':category(raw.title,raw.category),workMode:'unknown'};
   }
   if(feed.adapter==='successfactors'&&raw.countsTowardStrictCity===true&&raw.city==='Mannheim')fact={sourceId:raw.sourceId,title:raw.title,sourceUrl:raw.sourceUrl,location:raw.locationText??'Mannheim',jobCategory:raw.staffing?'staffing':category(raw.title,raw.category),workMode:'unknown',employer:raw.employer,department:raw.department??undefined,contractType:raw.jobType??undefined};
   if(feed.adapter==='dm'&&raw.countsTowardStrictCity===true&&raw.city==='Mannheim'&&Array.isArray(raw.locations)&&raw.locations.every((v:any)=>v.city==='Mannheim'&&['DEU','DE'].includes(v.country)&&/^68\d{3}$/.test(v.postalCode))){const places=raw.locations;fact={sourceId:raw.sourceId,title:raw.title,sourceUrl:raw.sourceUrl,location:`${places[0].postalCode} Mannheim`,jobCategory:category(raw.title,raw.category),workMode:'unknown',explicitWorkMode:raw.workplaceType==='vor Ort'?'onsite':undefined,employer:raw.employer,street:[...new Set(places.map((p:any)=>p.street).filter(Boolean))].join('; '),contractType:raw.jobType,expiresAt:[raw.validThrough,raw.postEndDate].filter(Boolean).sort((a:string,b:string)=>Date.parse(a)-Date.parse(b))[0]??null};}
   if(feed.adapter==='lidl'&&raw.countsTowardStrictCity===true&&raw.city==='Mannheim'&&raw.country==='DE'&&/^68\d{3}$/.test(raw.postalCode))fact={sourceId:raw.sourceId,title:raw.title,sourceUrl:raw.sourceUrl,location:`${raw.postalCode} Mannheim`,jobCategory:category(raw.title,raw.category),workMode:'unknown',employer:raw.employer,street:raw.street,contractType:raw.contractType,entryLevel:raw.entryLevel,employmentArea:raw.employmentArea,postingId:raw.postingId,expiresAt:raw.onlineUntil??null};
   if(feed.adapter==='rossmann'&&raw.countsTowardStrictCity===true&&raw.city==='Mannheim'&&raw.sourceId==='172512')fact={sourceId:raw.sourceId,title:raw.title,sourceUrl:raw.sourceUrl,location:'68309 Mannheim',jobCategory:category(raw.title,raw.category),workMode:'unknown',employer:raw.employer,street:'Geraer Ring 6',expiresAt:raw.validThrough??null};
   const job=fact&&projectOfficial(feed,fact,checked);if(job)projected.push({...job,...(source.freshnessAgingBasisUtc?{freshness_basis_at:source.freshnessAgingBasisUtc}:{})});else excluded++;
  }
  const unique=dedupeLicensed(projected);assert.equal(unique.jobs.length,source.cityVerifiedUnique-reposts.length,'Strict city projection must match the supplied row evidence');
  const complete=['aldi','rewe','dm','lidl','rossmann'].includes(feed.adapter!)||feed.adapter==='successfactors';
  const state:FeedSnapshot={version:1,feed_id:feed.id,policy_record_sha256:feed.policy_record_sha256,checked_at:checked,last_success_at:checked,complete,status:complete?'current':'partial',http_status:200,next_check_at:new Date(Date.parse(checked)+feed.refresh_seconds*1000).toISOString(),requests:0,received:source.jobs.length,duplicates:unique.duplicates+reposts.length,invalid:excluded,jobs:unique.jobs};
  await writeFeed(feed,state);results.push({source:feed.id,rows:state.jobs.length,source_checked_at:checked,timestamp_basis:timestampBasis,excluded_non_city:excluded,possible_reposts:reposts,complete:state.complete,source_rows_sha256:hash,work_modes:{onsite:state.jobs.filter(j=>j.work_mode==='onsite').length,hybrid:state.jobs.filter(j=>j.work_mode==='hybrid').length,unknown:state.jobs.filter(j=>j.work_mode==='unknown').length},categories:Object.fromEntries([...new Set(state.jobs.map(j=>j.job_category??'employment'))].map(c=>[c,state.jobs.filter(j=>(j.job_category??'employment')===c).length])),pilots:pilotCounts(state.jobs)});
 }
 const dir=resolve(process.argv[3]??'../evidence/engineering/SAVED-JOBS-STARTUP_2026-11-01');await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'OFFICIAL_IMPORT.json'),JSON.stringify({at:new Date().toISOString(),source_report:file,source_report_updated_at:packet.checkedAt,source_timestamp_advanced:false,new_source_requests:0,results},null,2)+'\n');console.log(JSON.stringify(results.map(r=>({source:r.source,rows:r.rows,possible_reposts:r.possible_reposts,complete:r.complete}))));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
