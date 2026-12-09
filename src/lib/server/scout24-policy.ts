/** Consumes the final exact LEG assessment; does not renew any legacy grants. */
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {resolve,relative} from "node:path";
import type {SourceRegistration} from "../public-jobs";
import {SCOUT_SOURCE,SCOUT_ENDPOINT} from "./scout24-html";
const sha=(x:Buffer|string)=>createHash('sha256').update(x).digest('hex');
export const scoutPolicyPath=()=>resolve('../docs/legal/DAX-SCOUT24_2026-10-29/SOURCE_POLICY.json');
export function scoutPolicy(now=Date.now()){
 try{
  const root=resolve('..'),body=readFileSync(scoutPolicyPath()),p=JSON.parse(body.toString('utf8'));
  for(const name of ['../evidence/data/COMPANY-DB-001_2026-10-26/engineering/host-holds.json','../evidence/data/COMPANY-DB-002_2026-10-29/engineering/host-holds.json','../evidence/engineering/ENG-INDEX-DAX_2026-10-29/host-holds.json']){
   try{const holds=JSON.parse(readFileSync(resolve(name),'utf8'));if((holds.hosts??[]).some((h:string)=>h.replace(/^www\./,'')==='scout24.com'))return null;}catch{}
  }
  const binding=JSON.parse(readFileSync(resolve('config/source-registry-oneoff.json'),'utf8'));
  if(binding.source_policy_sha256!==sha(body)||p.policy_id!=='LEG-DAX-SCOUT24-HTML-20261029'||p.source_id!==SCOUT_SOURCE||p.provider!=='official_html'||p.endpoint!==SCOUT_ENDPOINT||p.method!=='GET'||p.redirects_allowed!==false||p.decision!=='allow')return null;
  if(Date.parse(p.valid_from_utc)>now||Date.parse(p.valid_until_utc)<=now||!Number.isFinite(Date.parse(p.valid_until_utc)))return null;
  if(p.operations.one_off_private_acquisition!=='allow'||p.operations.local_private_job_list_and_matching!=='allow'||p.operations.recurring_scheduler_or_refresh!=='hold'||p.operations.public_display!=='hold')return null;
  if(p.caps.remaining_job_list_GETs!==1||p.caps.max_response_bytes!==1048576||p.caps.automatic_denial_retries!==0||p.caps.pagination_calls!==0||p.caps.remaining_service_schema_identity_checks!==0)return null;
  if(p.cache_and_retention.facts_retention_max_seconds!==86400||p.cache_and_retention.current_display_and_matching_max_seconds!==1800||p.cache_and_retention.raw_HTML_JD_contact_cookie_storage_seconds!==0)return null;
  if(!Array.isArray(p.evidence)||p.evidence.length<3)return null;
  for(const e of p.evidence){const target=resolve(root,e.path),rel=relative(root,target).replace(/\\/g,'/');if(!rel.startsWith('evidence/legal/DAX-SCOUT24_2026-10-29/')||sha(readFileSync(target))!==e.sha256)return null;}
  const boss=JSON.parse(readFileSync(resolve('../docs/boss/reviews/DAX_SCOUT24_SOURCE_DECISION_2026-10-29.json'),'utf8'));
  if(boss.policy_id!==p.policy_id||boss.source_id!==SCOUT_SOURCE||boss.operations.one_off_private_acquisition!=='allow')return null;
  return{value:p,sha256:sha(body),until:Date.parse(p.valid_until_utc)};
 }catch{return null;}
}
export function scoutPermission(source:SourceRegistration,purpose:string,now=Date.now()){
 const p=scoutPolicy(now),fail={allow:false,until:now,reason:'Exact one-off source policy/evidence unavailable'};
 if(!p||source.source_id!==SCOUT_SOURCE||source.ats!=='official_html'||source.instance!=='scout24'||source.slug!=='career-jobs'||source.employer_id!=='employer:scout24'||source.employer_name!=='Scout24 SE'||!source.enabled||source.use_status!=='private_metadata_allowed'||source.approved_job_hosts.length!==1||source.approved_job_hosts[0]!=='www.scout24.com')return fail;
 if(!['private_acquisition','private_eng'].includes(purpose))return fail;
 return{allow:true,until:p.until,reason:'Exact fresh Scout24 HTML narrow factual-use decision; no scheduled acquisition'};
}
