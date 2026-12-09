import {rankJobs,type Profile,type Match} from "./baseline";
import {INDEX_METHOD} from "./public-jobs";
import type {ConsumerPage as PublicPage,ConsumerSummary} from "./consumer-jobs";
import type {PublicSummary} from "./public-jobs";
import {AI_MODEL_LABEL,aiSignals,decodeVector,type AiQuery,type AiSignal} from "./ai-match";

export async function fetchPublic<T>(params:Record<string,string|number>,signal?:AbortSignal):Promise<T>{
  const abort=signal??AbortSignal.timeout(15000);
  for(let attempt=0;attempt<4;attempt++){
    abort.throwIfAborted();const response=await fetch(`/api/jobs?${new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)]))}`,{cache:"no-store",signal:abort});
    if(response.status===429&&attempt<3){const seconds=Math.min(5,Math.max(1,Number(response.headers.get("retry-after"))||1));await new Promise<void>((resolve,reject)=>{const stop=()=>{clearTimeout(timer);reject(abort.reason);};const timer=setTimeout(()=>{abort.removeEventListener("abort",stop);resolve();},seconds*1000);abort.addEventListener("abort",stop,{once:true});});continue;}
    const data=await response.json();if(!response.ok)throw new Error(data.error??"Job data unavailable");return data as T;
  }
  throw new Error("Job requests are busy; please retry later");
}
/** How the AI part of a run went: used, unavailable (rules only), or not requested. */
export type AiRunStatus={state:"used"|"unavailable"|"off";model:string;covered:number;queries:number;error?:string};
export type LocalComparison={matches:Match[];processed:number;total:number;retained:number;complete:boolean;ai:AiRunStatus};
/** Profile remains in this function/browser. Only fixed public snapshot pagination is requested.
 *  Pass 1 reads the whole pool; pass 2 adds the AI signal (calibrated across the pool) and ranks. */
export async function comparePublicSnapshot(profile:Profile,summary:PublicSummary|ConsumerSummary,options:{signal:AbortSignal;progress:(done:number,total:number)=>void;page?:(offset:number)=>Promise<PublicPage>;yield?:()=>Promise<void>;ai?:Promise<AiQuery[]>}):Promise<LocalComparison>{
  const fetchPage=options.page??(offset=>fetchPublic<PublicPage>({view:"match",snapshot:summary.snapshot_id,offset,limit:50},options.signal)),pause=options.yield??(()=>new Promise(r=>setTimeout(r,0)));
  let offset:number|null=0,processed=0;const pool:{job:PublicPage["jobs"][number];vector:Float32Array|null}[]=[],seen=new Set<string>();
  const compare=(a:Match,b:Match)=>Number(!!a.known_conflicts.length)-Number(!!b.known_conflicts.length)||b.score-a.score||(b.fit?.ai_similarity??0)-(a.fit?.ai_similarity??0)||a.job.title.length-b.job.title.length||a.job.job_id.localeCompare(b.job.job_id,"en");
  while(offset!==null){
    options.signal.throwIfAborted();const page=await fetchPage(offset);options.signal.throwIfAborted();
    if(page.snapshot_id!==summary.snapshot_id||page.total!==summary.total||page.offset!==offset||page.jobs.length>200||page.next_offset!==null&&page.next_offset!==offset+page.jobs.length||page.next_offset!==null&&!page.jobs.length)throw new Error("Matching pool/version changed; restart comparison");
    for(let i=0;i<page.jobs.length;i+=50){
      options.signal.throwIfAborted();const batch=page.jobs.slice(i,i+50);
      for(const raw of batch){
        if(seen.has(raw.job_id)||raw.country_status!=="in_scope"||raw.jd!=="")throw new Error("Invalid/duplicate metadata matching pool");seen.add(raw.job_id);
        const {ai_vector,...job}=raw;pool.push({job,vector:typeof ai_vector==="string"&&ai_vector?decodeVector(ai_vector):null});
      }
      processed+=batch.length;options.progress(processed,summary.total);await pause();
    }
    offset=page.next_offset;
  }
  options.signal.throwIfAborted();if(processed!==summary.total)throw new Error("Incomplete matching pool; no completed comparison saved");
  // AI signal: never blocks matching. If the model cannot load, the run is rules-only and says so.
  let ai:AiRunStatus={state:"off",model:AI_MODEL_LABEL,covered:pool.filter(p=>p.vector).length,queries:0},signals:Map<string,AiSignal>|undefined;
  if(options.ai){
    try{const queries=await options.ai;options.signal.throwIfAborted();
      if(queries.length&&ai.covered){signals=aiSignals(queries,pool.map(p=>({job_id:p.job.job_id,vector:p.vector})));ai={...ai,state:"used",queries:queries.length};}
      else ai={...ai,state:"unavailable",error:queries.length?"No job vectors yet":"Nothing in the profile to compare"};
    }catch(error){options.signal.throwIfAborted();ai={...ai,state:"unavailable",error:error instanceof Error?error.message:"AI model unavailable"};}
  }
  const top:Match[]=[];
  for(let i=0;i<pool.length;i+=500){
    options.signal.throwIfAborted();
    top.push(...rankJobs(profile,pool.slice(i,i+500).map(p=>p.job),signals).map(m=>({...m,method:INDEX_METHOD,unknowns:["Metadata only: all qualification, language, seniority and work-authorisation requirements are unknown; open the official posting."]})));
    await pause();
  }
  return{matches:top.sort(compare).map((m,i)=>({...m,rank:i+1})),processed,total:summary.total,retained:top.length,complete:true,ai};
}
