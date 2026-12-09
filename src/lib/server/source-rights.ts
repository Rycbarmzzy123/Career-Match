/** LEG009 native disposition evaluator; legal decisions are consumed, never generated here. */
import {createHash} from "node:crypto";
import {readFileSync,statSync} from "node:fs";
import {resolve,relative,sep} from "node:path";
import {z} from "zod";
import type {SourceRegistration} from "../public-jobs";
import {METADATA_FIELDS} from "./public-registry";
import {sourceEndpoint} from "./ats-adapters";
import {scoutPolicy,scoutPermission} from "./scout24-policy";
export const MODES=["local_preview","public_noncommercial","commercial"] as const;
export const PURPOSES=["private_acquisition","private_eng","public_display","commercial","jd","derivative","archive"] as const;
export type Mode=typeof MODES[number];export type Purpose=typeof PURPOSES[number];
const date=z.string().datetime({offset:true}),strings=z.array(z.string()).max(3000);
const permission=z.object({decision:z.enum(["allow","deny","unknown","conditional"]),operations:strings,allowed_fields:strings,maximum_retention_seconds:z.number().int().min(0).max(86400),evidence_refs:strings,reason:z.string().min(1),conditions:strings});
const endpoint=z.object({method:z.literal("GET"),origin:z.string().url(),pathname:z.string().startsWith("/"),query:z.record(z.string(),z.union([z.string(),z.number(),z.object({minimum:z.number().int().nonnegative(),maximum:z.number().int().nonnegative(),multipleOf:z.number().int().positive()}).refine(v=>v.minimum<=v.maximum)]))});
const record=z.object({policy_id:z.string().min(1),source_id:z.string(),provider:z.string(),instance:z.string(),slug:z.string(),employer_id:z.string(),employer_name:z.string(),approved_job_hosts:strings,metadata_fields:strings,endpoints:z.array(endpoint).min(1).max(40),legal_status:z.enum(["reviewed","unknown","needs_specific_review"]),basis_kind:z.enum(["reviewed_narrow_factual_use","documented_statutory_analysis","applicable_license","rights_holder_permission"]),reviewer:z.string().min(1),reviewed_at:date,valid_from:date,valid_until:date,revoked:z.boolean(),deny_epoch:z.number().int().nonnegative(),excluded_post_ids:z.array(z.union([z.string(),z.number()])),legacy_evidence_ref:z.string(),purposes:z.object(Object.fromEntries(PURPOSES.map(p=>[p,permission])) as Record<Purpose,typeof permission>)});
const proof=z.object({kind:z.enum(["project_authority","legal_review","source_discovery","historical_policy"]),path:z.string().max(400),sha256:z.string().regex(/^[a-f0-9]{64}$/i),retrieved_at:date,scope:z.string().min(1),limitations:z.string()});
const schema=z.object({schema_version:z.literal("1.0"),task:z.literal("LEG-009"),issued_at:date,valid_until:date,mode:z.enum(MODES),public_release_authorised:z.boolean(),commercial_release_authorised:z.boolean(),evidence_catalog:z.record(z.string(),proof),records:z.array(z.unknown()).max(3000),semantics:z.record(z.string(),z.unknown()),summary:z.record(z.string(),z.unknown())});
export type RightsRecord=z.infer<typeof record>;
export type RightsManifest=z.infer<typeof schema>&{deny:{sources:string[];employers:string[];posts:string[];fields:string[]};deny_epoch:number};
export const digest=(data:string|Buffer)=>createHash("sha256").update(data).digest("hex");
export const rightsPath=()=>resolve(process.env.CAREERMATCH_RIGHTS_MANIFEST??"../docs/legal/LEG-009_2026-10-22/SOURCE_PURPOSE_DISPOSITIONS.json");
export type RightsBundle={manifest:RightsManifest|null;records:Map<string,RightsRecord>;validEvidence:Set<string>;sha256:string;revision:string;error:string|null};
export function parseRights(text:string,verify:(path:string,sha:string)=>boolean,now=Date.now()):RightsBundle{
 const sha256=digest(text),bad=(error:string):RightsBundle=>({manifest:null,records:new Map(),validEvidence:new Set(),sha256,revision:sha256,error});
 try{
  if(Buffer.byteLength(text)>8_000_000)return bad("Permission manifest byte guard");const raw=schema.parse(JSON.parse(text));
  const entries=Object.entries(raw.evidence_catalog);if(entries.length>3000)return bad("Evidence bound exceeded");
  const validEvidence=new Set(entries.filter(([,e])=>Date.parse(e.retrieved_at)<=now&&verify(e.path,e.sha256)).map(([id])=>id)),records=new Map<string,RightsRecord>(),duplicate=new Set<string>();
  for(const item of raw.records){const parsed=record.safeParse(item);if(!parsed.success)continue;const r=parsed.data;if(records.has(r.source_id))duplicate.add(r.source_id);records.set(r.source_id,r);}for(const id of duplicate)records.delete(id);
  const manifest:RightsManifest={...raw,deny_epoch:Math.max(0,...[...records.values()].map(r=>r.deny_epoch)),deny:{sources:[...records.values()].filter(r=>r.revoked).map(r=>r.source_id),employers:[],posts:[...records.values()].flatMap(r=>r.excluded_post_ids.map(id=>`${r.source_id}:${id}`)),fields:[]}};
  return{manifest,records,validEvidence,sha256,revision:digest(sha256+JSON.stringify([...validEvidence].sort())),error:null};
 }catch{return bad("Missing/malformed reviewed disposition bundle");}
}
let cached:{stamp:string;paths:string[];fingerprint:string;bundle:RightsBundle}|undefined;
export function readRights():RightsBundle{
 const path=rightsPath(),root=resolve(".."),stamp=(p:string)=>{try{const s=statSync(p);return`${s.mtimeMs}:${s.size}`;}catch{return"missing";}},mainStamp=stamp(path);
 let text="",paths=cached?.stamp===mainStamp?cached.paths:[];
 if(!cached||cached.stamp!==mainStamp){try{text=readFileSync(path,"utf8").replace(/^\uFEFF/,"");if(Buffer.byteLength(text)<=8_000_000)paths=Object.values(JSON.parse(text).evidence_catalog??{}).slice(0,3000).map((e:any)=>resolve(root,e.path));}catch{}}
 const fingerprint=mainStamp+"|"+paths.map(stamp).join("|");if(cached?.fingerprint===fingerprint)return cached.bundle;
 if(!text)try{text=readFileSync(path,"utf8").replace(/^\uFEFF/,"");}catch{}
 const verify=(name:string,sha:string)=>{const p=resolve(root,name),rel=relative(root,p);if(rel.startsWith(".."+sep)||rel===".."||!/^((docs|evidence)[\\/](legal|boss|data)[\\/])/.test(rel))return false;try{return digest(readFileSync(p))===sha.toLowerCase();}catch{return false;}};
 const bundle=parseRights(text,verify);cached={stamp:mainStamp,paths,fingerprint,bundle};return bundle;
}
export type TrustedRuntime={mode:Mode|null;loopback:boolean;publicPrerequisites:boolean;commercialRelease:boolean;releaseRevision:string};
export function trustedRuntime(env:Partial<NodeJS.ProcessEnv>=process.env,args:string[]=process.argv):TrustedRuntime{
 const raw=env.CAREERMATCH_SERVING_MODE,mode=(MODES as readonly string[]).includes(raw??"")?raw as Mode:null;
 // The verified launcher supplies exactly one separated hostname option. Reject
 // repeats and compact alternatives rather than guessing which value Next uses.
 const hosts=args.flatMap((a,index)=>a==="--hostname"||a.startsWith("--hostname=")||a.startsWith("-H")?[index]:[]),index=hosts.length===1?hosts[0]:-1;
 const loopback=env.CAREERMATCH_LOCAL_LAUNCH==="loopback-v1"&&args.includes("start")&&index>=0&&["--hostname","-H"].includes(args[index])&&["127.0.0.1","::1"].includes(args[index+1]);
 let release:any=null,releaseRevision="missing";try{const t=readFileSync(resolve(env.CAREERMATCH_RELEASE_ARTIFACT??"config/release-approval.json"),"utf8");releaseRevision=digest(t);release=JSON.parse(t);}catch{}
 const facts=["operating_identity","controller_contact","hosting_and_logs","privacy_notice","source_permissions","synthetic_acceptance"],valid=release?.schema_version==="1.0"&&release.actor_type==="human"&&release.public_release===true&&typeof release.decision_evidence==="string"&&release.decision_evidence.length>0&&facts.every(k=>release.verified?.[k]===true)&&Date.parse(release.approved_at)<=Date.now()&&Date.parse(release.valid_until)>Date.now();
 return{mode,loopback,publicPrerequisites:!!valid,commercialRelease:!!valid&&release.commercial_release===true&&release.verified?.commercial_model===true,releaseRevision};
}
export function servingPurpose(r:TrustedRuntime):Purpose|null{return r.mode==="local_preview"?r.loopback?"private_eng":null:r.mode==="public_noncommercial"?r.publicPrerequisites?"public_display":null:r.mode==="commercial"?r.publicPrerequisites&&r.commercialRelease?"commercial":null:null;}
const equalSet=(a:string[],b:string[])=>a.length===b.length&&a.every(v=>b.includes(v));
const KNOWN_CONDITIONS=["Loopback local-preview only; no real CV/external applicant AI/outreach.","Exact source/provider/endpoint/host/field binding and evidence hashes must validate.","Source/employer/post holds, Bitwarden7930504003 and current suppression rules win.","No JD/logos/contacts/raw source-body log/archive or semantic features.","Policy expiry is independent of complete current job validation; no file-time freshness substitution.","Unknown/conditional/deny never treated as allow; no alternative-route bypass."];
function endpointMatches(rule:z.infer<typeof endpoint>,target:URL){
 if(rule.origin!==target.origin||rule.pathname!==target.pathname||target.username||target.password||target.protocol!=="https:")return false;
 if([...target.searchParams.keys()].length!==Object.keys(rule.query).length)return false;
 return Object.entries(rule.query).every(([key,spec])=>{const values=target.searchParams.getAll(key);if(values.length!==1)return false;const v=values[0];return typeof spec==="object"?/^\d+$/.test(v)&&Number(v)>=spec.minimum&&Number(v)<=spec.maximum&&Number(v)%spec.multipleOf===0:v===String(spec);});
}
export function evaluatePermission(b:RightsBundle,s:SourceRegistration,p:Purpose,now=Date.now(),url=sourceEndpoint(s)):{allow:boolean;until:number;reason:string}{
 if(s.ats==="official_html"){
  if(b.manifest?.deny.sources.includes(s.source_id)||b.manifest?.deny.employers.includes(s.employer_id))return{allow:false,until:now,reason:'Explicit source/employer revocation'};
  return url==="https://www.scout24.com/en/career/jobs"?scoutPermission(s,p,now):{allow:false,until:now,reason:"One-off source endpoint mismatch"};
 }
 const fail=(reason:string)=>({allow:false,until:now,reason}),m=b.manifest,r=b.records.get(s.source_id);if(!m||!r||!PURPOSES.includes(p))return fail("No reviewed source-purpose record");
 if(!s.enabled||s.use_status==="hold"||m.deny.sources.includes(s.source_id)||m.deny.employers.includes(s.employer_id))return fail("Source/employer held");
 if(r.source_id!==s.source_id||r.provider!==s.ats||r.instance!==s.instance||r.slug!==s.slug||r.employer_id!==s.employer_id||r.employer_name!==s.employer_name||!equalSet(r.approved_job_hosts,s.approved_job_hosts)||!equalSet(r.metadata_fields,s.allowed_fields)||r.legal_status!=="reviewed"||r.revoked)return fail("Source/field/review binding mismatch");
 const until=Math.min(Date.parse(r.valid_until),Date.parse(m.valid_until));if(Date.parse(m.issued_at)>now||Date.parse(r.reviewed_at)>now||Date.parse(r.valid_from)>now||until<=now||Date.parse(r.valid_from)>=until)return fail("Permission not currently valid");
 if(!r.endpoints.some(e=>endpointMatches(e,new URL(url))))return fail("Endpoint mismatch");
 const publicPurpose=p==="public_display"||p==="commercial";if(publicPurpose&&(m.mode==="local_preview"||!m.public_release_authorised||p==="commercial"&&!m.commercial_release_authorised))return fail("No public source scope");
 const names:Purpose[]=p==="commercial"?["public_display","commercial"]:[p],required=METADATA_FIELDS.filter(f=>p==="private_acquisition"||f!=="internal_job_id_for_prospect_filter");
 for(const name of names){const grant=r.purposes[name],ops=name==="private_eng"?["inspect_existing_saved_minimal_facts","render_loopback_preview","normalize_facts","count_current_permitted_posts"]:name==="private_acquisition"?["GET_published_metadata_content_false","project_minimal_facts","store_latest_bounded_metadata"]:["serve_minimal_metadata"];
  if(grant.decision!=="allow"||ops.some(op=>!grant.operations.includes(op))||required.some(f=>!grant.allowed_fields.includes(f)||m.deny.fields.includes(f))||grant.maximum_retention_seconds<s.retention_seconds||grant.conditions.some(c=>!KNOWN_CONDITIONS.includes(c))||publicPurpose&&grant.conditions.some(c=>c.startsWith("Loopback")))return fail("Purpose/operation/field/condition mismatch");
  if(grant.evidence_refs.some(id=>!b.validEvidence.has(id))||!grant.evidence_refs.some(id=>m.evidence_catalog[id]?.kind==="legal_review"))return fail("Verified legal evidence missing");
  if(s.ats!=="greenhouse"&&grant.evidence_refs.includes("LEG008_POLICY"))return fail("GH policy cannot supply a new ATS permission");
 }
 // No non-GH acquisition is currently granted by LEG009; endpoint/transport reviews must precede a future schema review.
 if(p==="private_acquisition"&&s.ats!=="greenhouse")return fail("No reviewed non-GH acquisition/transport operation");
 return{allow:true,until,reason:"Exact reviewed source-purpose disposition"};
}
export type ServingAccess={key:string;purpose:Purpose|null;runtime:TrustedRuntime;bundle:RightsBundle;allowed:SourceRegistration[];until:number};
export function servingAccess(registry:SourceRegistration[],bundle=readRights(),runtime=trustedRuntime(),now=Date.now()):ServingAccess{
 const purpose=servingPurpose(runtime),decisions=registry.map(s=>({s,r:purpose?evaluatePermission(bundle,s,purpose,now):{allow:false,until:now}})),allowed=decisions.filter(d=>d.r.allow).map(d=>d.s),until=Math.min(...decisions.filter(d=>d.r.allow).map(d=>d.r.until));
 return{key:digest(JSON.stringify([runtime.mode,purpose,runtime.loopback,runtime.releaseRevision,bundle.revision,bundle.manifest?.deny_epoch,scoutPolicy(now)?.sha256??'no-scout-permit',allowed.map(s=>s.source_id)])),purpose,runtime,bundle,allowed,until};
}
