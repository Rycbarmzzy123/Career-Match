/** One approved GET; only normalized private facts persist. Never run from a visitor/worker. */
import {writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {scoutPolicy,scoutPermission} from "../src/lib/server/scout24-policy";
import {parseScout24List,scoutDirectivesConflict,SCOUT_ENDPOINT,SCOUT_SOURCE} from "../src/lib/server/scout24-html";
import {readRegistry,publicStorePath} from "../src/lib/server/public-registry";
import {projectPost} from "../src/lib/server/public-ingestion";
import {emptyPublicStatus} from "../src/lib/server/public-source-status";
import {writeOneOffSnapshot,claimOneOffAttempt} from "../src/lib/server/oneoff-job-store";
import type {PublicSnapshot} from "../src/lib/public-jobs";
let stage='prepare';

async function main(){
 if(!process.argv.includes('--acquire'))throw new Error('Explicit one-off acquisition flag required');
 const policy=scoutPolicy(),source=readRegistry().find(s=>s.source_id===SCOUT_SOURCE);
 if(!policy||!source||!scoutPermission(source,'private_acquisition').allow)throw new Error('Exact current source permission unavailable');
 const directory=publicStorePath();
 // Exclusive persistent claim prevents second GETs on retries, restarts or expiry.
 if(process.argv.includes('--human-repair-read')&&process.argv.includes('--human-additional-read'))throw new Error('Choose only one acquisition authority');
 stage='claim';await claimOneOffAttempt(policy.value.policy_id,policy.sha256,directory,process.argv.includes('--human-repair-read')?'human-repair':process.argv.includes('--human-additional-read'));
 await new Promise(r=>setTimeout(r,2000));
 stage='fetch';const started=Date.now(),response=await fetch(SCOUT_ENDPOINT,{method:'GET',redirect:'manual',credentials:'omit',cache:'no-store',headers:{'User-Agent':'CareerMatch-PrivateFacts/0.1 (one approved official careers list)','Accept':'text/html'},signal:AbortSignal.timeout(15000)});
 if(response.status!==200){await response.body?.cancel();throw new Error('Official list unavailable; one-off budget consumed, no retry');}
 stage='bounded_read';const reader=response.body?.getReader();if(!reader)throw new Error('Missing list body');let size=0;const parts:Uint8Array[]=[];
 try{for(;;){const value=await reader.read();if(value.done)break;size+=value.value.length;if(size>1048576){await reader.cancel();throw new Error('Approved one-MiB cap exceeded; no retry');}parts.push(value.value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
 let html=new TextDecoder().decode(bytes);
 stage='directives';if(scoutDirectivesConflict(response.headers,html))throw new Error('Concrete source directive conflict; discard and stop');
 stage='parse';const parsed=parseScout24List(html);html='';
 if(scoutPolicy()?.sha256!==policy.sha256)throw new Error('Permission changed during one-off read; discard');
 stage='projection';const stamp=new Date().toISOString();
 const jobs=parsed.flatMap(f=>{const j=projectPost(f,source,stamp);return j?[{...j,company:f.hiring_entity||source.employer_name,actual_hiring_entity:f.hiring_entity,issuer_name:source.employer_name}]:[];});
 const eligible=jobs.filter(j=>j.country_status==='in_scope').length,unknown=jobs.filter(j=>j.country_status==='unknown').length,outside=jobs.filter(j=>j.country_status==='out_of_scope').length;
 const status={...emptyPublicStatus(source),status:'current' as const,http_status:200,attempts:1,attempted_at:stamp,fetched_at:stamp,validated_at:stamp,last_success_at:stamp,input:parsed.length,source_total:parsed.length,valid:jobs.length,unique:jobs.length,current:jobs.length,complete:true,nonprospect:jobs.length,prospect:parsed.length-jobs.length,in_scope:eligible,unknown_country:unknown,outside,error:null,etag:null,source_cache_control:null,acquisition_allowed:false};
 const id=createHash('sha256').update(SCOUT_SOURCE+'|'+stamp+'|'+jobs.map(j=>j.job_id).sort().join('|')).digest('hex').slice(0,24);
 const snapshot:PublicSnapshot={version:1,snapshot_id:'public-'+id,checked_at:stamp,policy_version:policy.value.policy_id,ttl_seconds:1800,retention_seconds:86400,sources:[status],jobs,suppressed_ids:[]};
 stage='private_store';await writeOneOffSnapshot(snapshot,directory);
 const aggregates={observed_at:stamp,source_id:SCOUT_SOURCE,policy_id:policy.value.policy_id,policy_sha256:policy.sha256,http_status:200,response_bytes:size,response_sha256:createHash('sha256').update(bytes).digest('hex'),elapsed_ms:Date.now()-started,list_GETs:1,observed_public_posts:parsed.length,eligible_GB_EU_posts:eligible,unknown_country:unknown,outside_market:outside,actual_hiring_entity_supplied:jobs.filter(j=>!!j.actual_hiring_entity).length,current_until:new Date(Date.parse(stamp)+1800000).toISOString(),raw_body_saved:false,real_rows_in_evidence_or_logs:false,automatic_refresh:false};
 await writeFile(resolve('../evidence/engineering/ENG-INDEX-DAX_2026-10-29/SCOUT24_ACQUISITION_AGGREGATES.json'),JSON.stringify(aggregates,null,2)+'\n');
 console.log(JSON.stringify(aggregates));
}
main().catch(async(error)=>{const report={event:'one_off_acquisition_stopped',at:new Date().toISOString(),stage,error_kind:error instanceof Error?error.name:'unknown',known_reason:error instanceof Error&&/^[A-Za-z0-9 ,;:.\-/]+$/.test(error.message)?error.message.slice(0,160):'Unexpected parser/transport error',raw_or_job_rows_logged:false,no_automatic_retry:true};await writeFile(resolve('../evidence/engineering/ENG-INDEX-DAX_2026-10-29/'+(process.argv.includes('--human-repair-read')?'SCOUT24_REPAIR_ERROR.json':'SCOUT24_ACQUISITION_ERROR.json')),JSON.stringify(report,null,2)+'\n').catch(()=>{});console.error(JSON.stringify(report));process.exitCode=1;});
