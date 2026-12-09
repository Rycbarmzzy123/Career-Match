/** Private application facts, never an upstream HTTP cache or snapshot archive. */
import {readFile,writeFile,mkdir,rename,unlink,open} from "node:fs/promises";
import {join} from "node:path";
import {createHash} from "node:crypto";
import type {PublicSnapshot} from "../public-jobs";
import {publicStorePath} from "./public-registry";
import {scoutPolicy} from "./scout24-policy";
import {SCOUT_SOURCE} from "./scout24-html";
export const oneOffPath=(directory=publicStorePath())=>join(directory,'oneoff-scout24.json');
type Envelope={version:1;policy_id:string;policy_sha256:string;retain_until:string;snapshot:PublicSnapshot};
export async function claimOneOffAttempt(policyId:string,policySha:string,directory=publicStorePath(),humanExtension:boolean|'human-repair'=false){
 if(humanExtension==='human-repair'){
  const permit=JSON.parse(await readFile(join(process.cwd(),'../evidence/engineering/SAVED-JOBS-RECOVERY_2026-10-30/REPAIR_SCOPE.json'),'utf8'));
  if(permit.actor_type!=='human'||permit.scope_reopened!==true||permit.repair_list_GET_budget!==1||permit.endpoint!=='https://www.scout24.com/en/career/jobs'||permit.policy_id!==policyId||permit.policy_sha256!==policySha)throw new Error('Current job-repair scope unavailable');
  for(const name of ['scout24-oneoff-attempt.json','scout24-oneoff-additional-20261030.json']){
   const previous=JSON.parse(await readFile(join(directory,name),'utf8'));
   if(previous.policy_id!==policyId||previous.policy_sha256!==policySha)throw new Error('Prior consumed acquisition claim mismatch');
  }
 }else if(humanExtension){
  const permit=JSON.parse(await readFile(join(process.cwd(),'../evidence/engineering/ENG-INDEX-DAX_2026-10-29/SCOUT24_HUMAN_READ_EXTENSION.json'),'utf8'));
  if(permit.actor_type!=='human'||permit.additional_GETs!==1||permit.endpoint!=='https://www.scout24.com/en/career/jobs'||permit.policy_id!==policyId||permit.policy_sha256!==policySha||permit.question_item_id!=='call_906c232de0674c46a9754a2e548f3b01')throw new Error('Explicit additional-read authority unavailable');
  await readFile(join(directory,'scout24-oneoff-attempt.json'),'utf8');
 }
 await mkdir(directory,{recursive:true});const claim=await open(join(directory,humanExtension==='human-repair'?'scout24-oneoff-repair-20261030.json':humanExtension?'scout24-oneoff-additional-20261030.json':'scout24-oneoff-attempt.json'),'wx');
 try{await claim.writeFile(JSON.stringify({policy_id:policyId,policy_sha256:policySha,attempted_at:new Date().toISOString(),maximum_calls:1,human_extension:humanExtension}));}finally{await claim.close();}
}
export async function writeOneOffSnapshot(snapshot:PublicSnapshot,directory=publicStorePath(),now=Date.now()){
 const p=scoutPolicy(now);if(!p||snapshot.sources.length!==1||snapshot.sources[0].source_id!==SCOUT_SOURCE||snapshot.jobs.some(j=>j.source_id!==SCOUT_SOURCE||j.jd!==''||j.departments.length||new URL(j.source_url).hostname!=='www.scout24.com'))throw new Error('One-off fact scope mismatch');
 const retain=Math.min(now+86400000,p.until);await mkdir(directory,{recursive:true});
 const data:Envelope={version:1,policy_id:p.value.policy_id,policy_sha256:p.sha256,retain_until:new Date(retain).toISOString(),snapshot};
 const temporary=oneOffPath(directory)+'.tmp';
 try{await writeFile(temporary,JSON.stringify(data),{encoding:'utf8',mode:0o600});await rename(temporary,oneOffPath(directory));}finally{await unlink(temporary).catch(()=>{});}
}
export async function readOneOffSnapshot(directory=publicStorePath(),now=Date.now()):Promise<PublicSnapshot|null>{
 const target=oneOffPath(directory);
 try{
  const raw=await readFile(target,'utf8');if(Buffer.byteLength(raw)>2000000)throw new Error('Private fact store guard');
  const data=JSON.parse(raw) as Envelope,p=scoutPolicy(now);
  if(!p||data.version!==1||data.policy_sha256!==p.sha256||Date.parse(data.retain_until)<=now){await unlink(target).catch(()=>{});return null;}
  if(data.snapshot.sources.length!==1||data.snapshot.sources[0].source_id!==SCOUT_SOURCE||data.snapshot.jobs.some(j=>j.source_id!==SCOUT_SOURCE||j.jd!==''||j.departments.length||new URL(j.source_url).hostname!=='www.scout24.com'))throw new Error('Private fact schema mismatch');
  return data.snapshot;
 }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')await unlink(target).catch(()=>{});return null;}
}
export async function mergedLocalSnapshot(base:PublicSnapshot|null,directory=publicStorePath(),now=Date.now()):Promise<PublicSnapshot|null>{
 const one=await readOneOffSnapshot(directory,now);if(!one)return base;
 if(!base)return one;
 const jobs=[...base.jobs.filter(j=>j.source_id!==SCOUT_SOURCE),...one.jobs];
 const sources=[...base.sources.filter(s=>s.source_id!==SCOUT_SOURCE),...one.sources];
 const id=createHash('sha256').update(base.snapshot_id+'|'+one.snapshot_id).digest('hex').slice(0,24);
 return{...base,snapshot_id:'public-'+id,checked_at:one.checked_at,sources,jobs};
}
