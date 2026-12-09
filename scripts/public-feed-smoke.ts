/** Authorised three-request anonymous Himalayas schema/supply smoke; no raw bodies retained. */
import {mkdir,open,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
async function main(){
 const dir=resolve('../evidence/engineering/PUBLIC-RELEASE_2026-10-31');await mkdir(dir,{recursive:true});
 await mkdir('.local-public-jobs',{recursive:true});const claim=await open('.local-public-jobs/himalayas-smoke-20261030.json','wx');await claim.writeFile(JSON.stringify({at:new Date().toISOString(),maximum_requests:3}));await claim.close();
 const requests=[];const seen=new Set<string>();
 for(const country of ['DE','GB','FI']){
  if(requests.length)await new Promise(r=>setTimeout(r,2100));
  const url=`https://himalayas.app/jobs/api/search?country=${country}&page=1`;
  const response=await fetch(url,{redirect:'manual',credentials:'omit',headers:{Accept:'application/json','User-Agent':'CareerMatch-PublicBeta/0.1 (licensed job search)'},signal:AbortSignal.timeout(15000)});
  if(response.status!==200){await response.body?.cancel();requests.push({country,status:response.status,stopped:true});break;}
  const reader=response.body!.getReader(),parts:Uint8Array[]=[];let size=0;
  try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;if(size>2097152){await reader.cancel();throw new Error('Two MiB smoke limit exceeded');}parts.push(p.value);}}finally{reader.releaseLock();}
  const bytes=Buffer.concat(parts),body=JSON.parse(bytes.toString('utf8')),jobs=body.jobs??[];if(!Array.isArray(jobs)||jobs.length>20)throw new Error('Unexpected schema/page size');
  let unique=0;for(const row of jobs){if(typeof row.guid==='string'&&!seen.has(row.guid)){seen.add(row.guid);unique++;}}
  requests.push({country,status:200,bytes:size,sha256:createHash('sha256').update(bytes).digest('hex'),top_level_keys:Object.keys(body),job_field_keys:jobs.length?Object.keys(jobs[0]):[],returned:jobs.length,new_unique:unique,provider_estimated_total:body.totalCount??null,physical_onsite_hybrid:0,remote_only:true});
 }
 const report={at:new Date().toISOString(),source:'Himalayas public API',source_docs:'https://himalayas.app/api',terms:'https://himalayas.app/terms#terms-and-conditions-for-api-users',requests,unique_smoke_posts:seen.size,pilot_physical_posts:{Mannheim:0,Manchester:0,Helsinki:0},raw_body_or_rows_saved:false,interpretation:'Remote-only source; these smoke rows are not a complete inventory and do not meet physical pilot supply. Country search totals are provider estimates, not our imported counts.'};
 await writeFile(resolve(dir,'HIMALAYAS_SMOKE.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Smoke failed');process.exitCode=1;});
