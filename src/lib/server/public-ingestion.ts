/** Public metadata ingestion only. Never imported by a visitor query handler. */
import {createHash} from "node:crypto";
import {classifyLocation} from "../city-density";
import {CITY_REGISTRY,referenceIsUsable} from "../geographic-cities";
import {locationCountries,MARKET_COUNTRIES} from "../market-geography";
import type {PublicJob,PublicSnapshot,PublicSourceStatus,SourceRegistration} from "../public-jobs";
import {MAX_REFRESH_SECONDS,PUBLIC_FRESHNESS_SECONDS} from "../public-jobs";
import {MAX_INDEX_JOBS,validateRegistry} from "./public-registry";
import {adapterFor,allowedJobHost,MAX_PAGES,PROVIDER_GAP_MS,type NormalizedPost} from "./ats-adapters";
import type {Ats} from "../public-jobs";
import {acquisitionPermit,type AcquisitionPermit} from "./acquisition-policy";

const countryCodes=new Set(MARKET_COUNTRIES.map(c=>c.code));
const references=CITY_REGISTRY.cities.filter(referenceIsUsable);
import {emptyPublicStatus,sourceEndpoint} from "./public-source-status";
export {emptyPublicStatus,sourceEndpoint} from "./public-source-status";
const digest=(data:unknown)=>createHash("sha256").update(JSON.stringify(data)).digest("hex").slice(0,24);
/** Explicit interest-pool titles are not current vacancies even when internal_job_id is non-null. */
export function explicitProspectTitle(title:string){
  return /^(?:open|general|spontaneous|unsolicited) applications?(?:\s*[-–—:(/|]|$)/i.test(title.trim())||/^(?:spontan(?:ansökan|ansokan|søknad|ansøgning|bewerbung)|open sollicitatie|candidature spontanée|candidatura (?:espontánea|espontanea|spontanea))(?=$|[\s,:(/|–—-])/i.test(title.trim())||/^(?:join|register|sign up)\b.{0,80}\btalent (?:pool|community)\b/i.test(title.trim())||/\bexpression of interest\b.{0,80}\bfuture opportunit/i.test(title)||/^initiativbewerbung\b/i.test(title.trim())||/^(?:talent ?pool|talentpool)\b/i.test(title.trim());
}
/** Projects one normalized post. Structured ATS country fields win over text; text falls back to the city gazetteer. */
export function projectPost(post:NormalizedPost,s:SourceRegistration,stamp:string):PublicJob|null{
  if(explicitProspectTitle(post.title))return null;
  if(typeof post.post_id==="number"?!Number.isSafeInteger(post.post_id)||post.post_id<=0:!/^[A-Za-z0-9_-]{1,64}$/.test(post.post_id))throw new Error("Invalid post ID");
  let url:URL;try{url=new URL(post.url);}catch{throw new Error("Missing/invalid official job URL");}
  if(url.protocol!=="https:"||url.username||url.password||url.port||url.href.length>1800||!allowedJobHost(s,url.hostname))throw new Error("Unapproved official navigation URL");
  const title=post.title||"Title unknown",location=post.location||null;
  let countries:string[],outside:boolean;
  if(post.countries?.length){
    countries=[...new Set(post.countries.filter(c=>countryCodes.has(c)))].sort();
    outside=!countries.length;
  }else{
    const proof=locationCountries(location),rule=s.location_rules?.find(r=>r.label===location&&r.evidence_urls.length>0);
    countries=[...new Set((proof.countries.length?proof.countries:rule?.countries??[]).filter(c=>countryCodes.has(c)))].sort();
    outside=proof.outside;
  }
  const group=classifyLocation(location),matches=group.kind==="city"?references.filter(r=>r.city===group.city&&countries.includes(r.country)):[];
  return{job_id:`${s.source_id}:${post.post_id}`,source_id:s.source_id,employer_id:s.employer_id,source:s.ats,source_url:url.href,board_token:s.slug,post_id:post.post_id,company:s.employer_name,title,location,fetched_at:stamp,validated_at:stamp,updated_at:post.updated_at,departments:[],jd:"",availability:"current",countries,country_status:countries.length?"in_scope":outside?"out_of_scope":"unknown",mapped_city_id:matches.length===1?matches[0].id:null,city_label:group.city,location_kind:group.kind,feature_status:"metadata_only"};
}
/** Projects one raw provider record (for Greenhouse: a jobs[] row). */
export function projectPublicJob(row:unknown,s:SourceRegistration,stamp:string):PublicJob|null{
  const post=adapterFor(s.ats).normalize(row,s);
  return post?projectPost(post,s,stamp):null;
}
const BODY_LIMIT=24_000_000;
async function boundedText(response:Response){
  const reader=response.body?.getReader();if(!reader)throw new Error("Empty metadata response");
  const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>BODY_LIMIT){await reader.cancel();throw new Error("Metadata source exceeds 24MB guard; not truncated");}chunks.push(next.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return new TextDecoder().decode(bytes);
}
type Options={now?:()=>number;fetcher?:(url:string,init:RequestInit)=>Promise<Response>;sleep?:(ms:number)=>Promise<void>;concurrency?:number;acquisition?:(source:SourceRegistration,url:string)=>boolean|AcquisitionPermit};
const USER_AGENT="CareerMatch-JobIndex/0.2 (job metadata index; titles, locations and links only)";
export function createPublicIngestor(raw:unknown,options:Options={}){
  const sources=validateRegistry(raw),now=options.now??Date.now,fetcher=options.fetcher??fetch,sleep=options.sleep??(ms=>new Promise(r=>setTimeout(r,ms)));
  let pending:Promise<PublicSnapshot>|null=null;
  const permit=(s:SourceRegistration,url:string)=>{const result=(options.acquisition??acquisitionPermit)(s,url);return typeof result==="boolean"?{allow:result,key:"trusted-test-injection"}:result;};
  // Slots are reserved synchronously, so parallel workers never burst one provider.
  const nextSlot=new Map<Ats,number>();
  async function throttle(ats:Ats){
    const gap=PROVIDER_GAP_MS[ats];if(!gap)return;
    const at=Math.max(now(),nextSlot.get(ats)??0);nextSlot.set(ats,at+gap);
    const wait=at-now();if(wait>0)await sleep(wait);
  }
  async function one(s:SourceRegistration,previous:PublicSnapshot|null){
    const adapter=adapterFor(s.ats);
    const oldStatus=previous?.sources.find(row=>row.source_id===s.source_id),old=(previous?.jobs??[]).filter(j=>j.source_id===s.source_id&&now()-Date.parse(j.validated_at)<s.retention_seconds*1000);
    const status={...emptyPublicStatus(s),...oldStatus,attempted_at:new Date(now()).toISOString(),attempts:0,changes:{added:0,changed:0,removed:[] as string[],removals_confirmed:false}};
    const representationAge=oldStatus?.validated_at?now()-Date.parse(oldStatus.validated_at):Infinity;
    const retainedComplete=!!oldStatus&&oldStatus.status==="current"&&oldStatus.complete&&representationAge>=0&&representationAge<s.retention_seconds*1000&&old.length===oldStatus.current&&old.length===oldStatus.unique&&old.length===oldStatus.nonprospect&&old.every(j=>j.availability==="current"&&j.validated_at===oldStatus.validated_at);
    // Migrate the initial local-policy marker; an observed provider 401/403 remains a hard hold.
    if(oldStatus?.http_status===null&&["Source policy hold","Access hold persists; operator review required"].includes(oldStatus.error??"")){status.blocked=false;status.next_allowed_at=null;}
    const fail=(reason:string,kind:PublicSourceStatus["status"]="unavailable")=>{status.status=kind;status.error=reason;status.complete=false;status.current=0;status.stale=old.length;status.in_scope=0;return{status,jobs:old.map(j=>({...j,availability:"stale" as const}))};};
    if(!s.enabled||s.use_status!=="private_metadata_allowed")return{status:{...status,status:"denied" as const,error:"Source policy hold",blocked:status.blocked,complete:false,current:0,stale:0},jobs:[]};
    if(status.blocked)return fail("Access hold persists; operator review required","denied");
    const noAcquisition=()=>({status:oldStatus?{...oldStatus,acquisition_allowed:false}:{...status,status:"unavailable" as const,complete:false,current:0,error:"Awaiting reviewed acquisition purpose",acquisition_allowed:false},jobs:old});
    const firstPermit=permit(s,sourceEndpoint(s));if(!firstPermit.allow)return noAcquisition();
    // A stored schedule from an older (longer) refresh setting is shortened to the current one;
    // provider rate-limit cooldowns (retry_after) are always honoured as recorded.
    const scheduled=status.next_allowed_at?Date.parse(status.next_allowed_at):NaN,lastAttempt=Date.parse(oldStatus?.attempted_at??"");
    const due=status.retry_after||!Number.isFinite(lastAttempt)?scheduled:Math.min(scheduled,lastAttempt+s.refresh_seconds*1000);
    if(Number.isFinite(due)&&due>now())return{status:oldStatus??status,jobs:old};
    try{
      const items:unknown[]=[];let declaredTotal:number|null=null,etag:string|null=null,truncated=false;
      for(let page=0;page<MAX_PAGES;page++){
        let response:Response|null=null;
        if(page)await sleep(1000);
        for(let attempt=0;attempt<2;attempt++){
          status.attempts++;const headers:Record<string,string>={Accept:"application/json, application/xml, application/rss+xml;q=0.9, */*;q=0.5","User-Agent":USER_AGENT};
          if(!adapter.paged&&retainedComplete&&oldStatus?.etag)headers["If-None-Match"]=oldStatus.etag;
          await throttle(s.ats);
          const before=permit(s,sourceEndpoint(s,page));if(!before.allow||before.key!==firstPermit.key)return noAcquisition();
          try{response=await fetcher(sourceEndpoint(s,page),{method:"GET",headers,credentials:"omit",redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(10000)});}catch{if(!attempt){await sleep(300);continue;}throw new Error("Metadata timeout/network failure after bounded attempts");}
          const after=permit(s,sourceEndpoint(s,page));if(!after.allow||after.key!==before.key){await response.body?.cancel();return noAcquisition();}
          break;
        }
        if(!response)throw new Error("No metadata response");
        status.http_status=response.status;status.source_cache_control=response.headers.get("cache-control");
        const originAge=Number(status.source_cache_control?.match(/(?:^|,)\s*max-age=(\d+)/i)?.[1]??0);
        // Honour a provider max-age, but never past the freshness window (posts would expire unseen).
        status.next_allowed_at=new Date(now()+Math.max(s.refresh_seconds,Math.min(originAge,MAX_REFRESH_SECONDS))*1000).toISOString();
        if([401,403].includes(response.status)){status.blocked=true;await response.body?.cancel();return fail(`HTTP ${response.status}; stopped`,"denied");}
        if(response.status===429){const retry=response.headers.get("retry-after"),delay=retry&&/^\d+$/.test(retry)?Number(retry)*1000:retry?Math.max(0,Date.parse(retry)-now()):900000;status.next_allowed_at=new Date(now()+Math.max(s.refresh_seconds*1000,Number.isFinite(delay)?delay:900000)).toISOString();status.retry_after=status.next_allowed_at;await response.body?.cancel();return fail("HTTP 429; cooldown respected, no immediate retry","rate_limited");}
        const stamp=new Date(now()).toISOString();
        if(response.status===304&&page===0){
          if(!retainedComplete||!oldStatus?.etag)throw new Error("304 without a matching retained complete metadata representation");
          const jobs=old.map(j=>({...j,availability:"current" as const,validated_at:stamp}));
          Object.assign(status,{status:"current",error:null,validated_at:stamp,last_success_at:stamp,current:jobs.length,stale:0,complete:true,changes:{added:0,changed:0,removed:[],removals_confirmed:true}});return{status,jobs};
        }
        if(response.status!==200){await response.body?.cancel();throw new Error(`HTTP ${response.status}; no redirects/alternate hosts`);}
        const parsed=adapter.parse(await boundedText(response),s);
        if(page===0)etag=response.headers.get("etag");
        items.push(...parsed.items);
        if(parsed.total!==null)declaredTotal=(declaredTotal??0)+parsed.total;
        if(!parsed.next)break;
        if(page===MAX_PAGES-1)truncated=true;
      }
      if(items.length>20000)throw new Error("Board exceeds 20000 records; no removals inferred");
      Object.assign(status,{input:items.length,source_total:declaredTotal??items.length,valid:0,unique:0,duplicates:0,invalid:0,prospect:0,nonprospect:0,in_scope:0,unknown_country:0,outside:0,excluded:[],warnings:[]});
      const stamp=new Date(now()).toISOString();
      const rows=new Map<string,PublicJob>();let ambiguous=truncated;
      for(let i=0;i<items.length;i++){
        try{const job=projectPublicJob(items[i],s,stamp);if(!job){status.prospect++;continue;}status.valid++;if(rows.has(job.job_id)){status.duplicates++;if(digest(rows.get(job.job_id))!==digest(job))ambiguous=true;}else rows.set(job.job_id,job);}catch(error){status.invalid++;if(status.excluded.length<10)status.excluded.push({index:i,post_id:null,reason:error instanceof Error?error.message.slice(0,200):"Invalid metadata fields"});}
      }
      const complete=status.invalid===0&&!ambiguous,newJobs=[...rows.values()],oldIds=new Set(old.map(j=>j.job_id)),oldById=new Map(old.map(j=>[j.job_id,j]));
      const finalPermit=permit(s,sourceEndpoint(s));if(!finalPermit.allow||finalPermit.key!==firstPermit.key)return noAcquisition();
      status.unique=rows.size;status.nonprospect=rows.size;status.in_scope=newJobs.filter(j=>j.country_status==="in_scope").length;status.unknown_country=newJobs.filter(j=>j.country_status==="unknown").length;status.outside=newJobs.filter(j=>j.country_status==="out_of_scope").length;
      status.changes={added:newJobs.filter(j=>!oldIds.has(j.job_id)).length,changed:newJobs.filter(j=>{const p=oldById.get(j.job_id);return p&&(p.title!==j.title||p.location!==j.location||p.source_url!==j.source_url);}).length,removed:complete?old.filter(j=>!rows.has(j.job_id)).map(j=>j.job_id):[],removals_confirmed:complete};
      const stale=complete?[]:old.filter(j=>!rows.has(j.job_id)).map(j=>({...j,availability:"stale" as const}));
      Object.assign(status,{status:complete?"current":"partial",complete,current:newJobs.length,stale:stale.length,fetched_at:stamp,validated_at:stamp,last_success_at:complete?stamp:status.last_success_at,error:complete?null:truncated?"Page limit reached; unseen records stale":"Partial metadata response; unseen records stale",etag:complete&&!adapter.paged?etag:null,retry_after:null});
      return{status,jobs:[...newJobs,...stale]};
    }catch(error){return fail(error instanceof Error?error.message:"Metadata failure");}
  }
  async function cycle(previous:PublicSnapshot|null,emit?:(snapshot:PublicSnapshot)=>Promise<void>){
    const outputs=new Map<string,Awaited<ReturnType<typeof one>>>();let cursor=0;
    const snapshot=():PublicSnapshot=>{
      const stamps=sources.map(s=>outputs.get(s.source_id)??{status:{...emptyPublicStatus(s),...previous?.sources.find(v=>v.source_id===s.source_id)},jobs:(previous?.jobs??[]).filter(j=>j.source_id===s.source_id)});
      const records=stamps.flatMap(v=>v.jobs);
      if(records.length>MAX_INDEX_JOBS||Buffer.byteLength(JSON.stringify(records))>200_000_000)throw new Error("Public working-set guard exceeded; no snapshot committed");
      const actualChecks=stamps.filter(v=>sources.some(s=>s.source_id===v.status.source_id&&s.enabled&&s.use_status==="private_metadata_allowed")).map(v=>Date.parse(v.status.attempted_at)).filter(Number.isFinite);
      return{version:1,snapshot_id:`public-${digest(stamps.map(v=>[v.status.source_id,v.status.status,v.status.validated_at,v.jobs.map(j=>[j.job_id,j.title,j.location,j.availability])]))}`,checked_at:new Date(actualChecks.length?Math.max(...actualChecks):now()).toISOString(),policy_version:"LEG008-minimal-facts-v1-freshness1800",ttl_seconds:PUBLIC_FRESHNESS_SECONDS,retention_seconds:86400,sources:stamps.map(v=>v.status),jobs:records,suppressed_ids:previous?.suppressed_ids??[]};
    };
    // Different ATS hosts are independent, but stay polite overall: bounded workers, sequential per source.
    const workers=Math.max(1,Math.min(options.concurrency??2,sources.length));
    await Promise.all(Array.from({length:workers},async()=>{while(cursor<sources.length){const s=sources[cursor++];outputs.set(s.source_id,await one(s,previous));}}));
    const final=snapshot();if(emit)await emit(final);return final;
  }
  return{run(previous:PublicSnapshot|null=null,emit?:(snapshot:PublicSnapshot)=>Promise<void>){if(pending)return pending;pending=cycle(previous,emit).finally(()=>{pending=null;});return pending;}};
}
