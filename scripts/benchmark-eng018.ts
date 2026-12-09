/** In-process route-handler benchmark. Never sends HTTP to a local/denied origin. */
import {cpus,totalmem,platform,arch} from "node:os";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {gzipSync} from "node:zlib";
import {performance} from "node:perf_hooks";
import {METADATA_FIELDS,readRegistry} from "../src/lib/server/public-registry";
import {emptyPublicStatus,projectPublicJob} from "../src/lib/server/public-ingestion";
import {readPublicSnapshot,writePublicSnapshot} from "../src/lib/server/public-store";
import {publicIndex} from "../src/lib/server/public-index";
import {GET} from "../src/app/api/jobs/route";
import {comparePublicSnapshot} from "../src/lib/public-client";
import {extractProfile,SYNTHETIC_CV} from "../src/lib/baseline";
import type {PublicJob,PublicPage,PublicSnapshot,PublicSummary,SourceRegistration} from "../src/lib/public-jobs";

async function main(){
  const mode=process.argv[2]??"actual",count=Number(mode),synthetic=mode!=="actual",rss:{stage:string;bytes:number}[]=[],sample=(stage:string)=>rss.push({stage,bytes:process.memoryUsage().rss});sample("process_start");let directory:string|undefined;
  try{
    if(synthetic){
      if(![10000,50000].includes(count))throw new Error("Use actual, 10000 or 50000");
      directory=await mkdtemp(join(process.cwd(),".local-jobs-perf-"));const date=new Date().toISOString();
      const sources:SourceRegistration[]=Array.from({length:55},(_,i)=>({source_id:`greenhouse:global:synthetic${i}`,ats:"greenhouse",instance:"global",slug:`synthetic${i}`,employer_id:`employer:synthetic${i}`,employer_name:`SYNTHETIC employer ${i}`,official_identity_urls:["https://example.test/careers"],identity_checked_at:date,seed_version:"SYNTHETIC",seed_license:"SYNTHETIC; not supply or user evidence",use_status:"private_metadata_allowed",allowed_fields:METADATA_FIELDS,enabled:true,policy_evidence:"SYNTHETIC",approved_job_hosts:[],refresh_seconds:900,retention_seconds:86400}));
      const jobs:PublicJob[]=Array.from({length:count},(_,i)=>{const s=sources[i%55];return projectPublicJob({id:i+1,internal_job_id:i+100000,title:`SYNTHETIC ${i%3?"Product":"Finance"} analyst ${i}`,absolute_url:`https://job-boards.greenhouse.io/${s.slug}/jobs/${i+1}`,updated_at:date,location:{name:["Berlin, Berlin, Germany","Paris, France","London, United Kingdom"][i%3]}},s,date)!;});
      const statuses=sources.map(s=>{const rows=jobs.filter(j=>j.source_id===s.source_id);return{...emptyPublicStatus(s),status:"current" as const,complete:true,http_status:200,attempted_at:date,validated_at:date,fetched_at:date,last_success_at:date,input:rows.length,valid:rows.length,unique:rows.length,current:rows.length,nonprospect:rows.length,in_scope:rows.length,error:null};});
      const snapshot:PublicSnapshot={version:1,snapshot_id:"public-aaaaaaaaaaaaaaaaaaaaaaaa",checked_at:date,policy_version:"SYNTHETIC",ttl_seconds:900,retention_seconds:86400,sources:statuses,jobs,suppressed_ids:[]};
      await writeFile(join(directory,"registry.json"),JSON.stringify({sources}));await writePublicSnapshot(snapshot,directory);process.env.CAREERMATCH_SOURCE_REGISTRY=join(directory,"registry.json");process.env.CAREERMATCH_PUBLIC_STORE=directory;
    }
    const inventory=await readPublicSnapshot();if(!inventory)throw new Error("No actual snapshot");sample("inventory_loaded");
    let upstreamCalls=0;globalThis.fetch=async()=>{upstreamCalls++;throw new Error("Benchmark must never fetch ATS/network");};
    const call=async(params:Record<string,string|number>)=>{const start=performance.now(),response=await GET(new Request(`https://unit.test/api/jobs?${new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)]))}`)),bytes=new Uint8Array(await response.arrayBuffer());return{ms:performance.now()-start,status:response.status,bytes,data:JSON.parse(new TextDecoder().decode(bytes))};};
    const cold=await call({view:"summary"}),loadStart=performance.now();await publicIndex().reload();const indexLoadMs=performance.now()-loadStart;
    const summaryReply=await call({view:"summary"});if(summaryReply.status!==200)throw new Error(summaryReply.data.error);const summary=summaryReply.data as PublicSummary;sample("prepared_index");
    const standard={view:"page",snapshot:summary.snapshot_id},page=await call(standard),map=await call({view:"map",snapshot:summary.snapshot_id}),match=await call({view:"match",snapshot:summary.snapshot_id});
    const times:number[]=[];for(let i=0;i<20;i++){const result=await call(i%2?{...standard,offset:i*5}:{view:"map",snapshot:summary.snapshot_id,country:"DE"});if(result.status!==200)throw new Error("Warm query failed");times.push(result.ms);}
    const concurrentStart=performance.now(),concurrent=await Promise.all(Array.from({length:20},(_,i)=>call({...standard,offset:i*5}))),concurrentMs=performance.now()-concurrentStart;sample("after_20_concurrent");
    const profile=extractProfile(SYNTHETIC_CV);profile.confirmed_by_user=true;profile.preferences.intentions=["Finance","Product",""];let yields=0;const localStart=performance.now();
    const ranked=await comparePublicSnapshot(profile,summary,{signal:new AbortController().signal,progress:()=>{},page:async offset=>{const result=await call({view:"match",snapshot:summary.snapshot_id,offset,limit:200});if(result.status!==200)throw new Error("Matching version expired");return result.data as PublicPage;},yield:async()=>{yields++;await new Promise(r=>setTimeout(r,0));}});const localMs=performance.now()-localStart;sample("after_full_local_comparison");
    const payload=(r:typeof page)=>({raw_bytes:r.bytes.length,gzip_bytes:gzipSync(r.bytes).length,posts:r.data.jobs?.length??undefined}),sorted=times.toSorted((a,b)=>a-b),p95=sorted[Math.ceil(sorted.length*.95)-1];
    const report={captured_at:new Date().toISOString(),mode:synthetic?"[SYNTHETIC] capacity fixture":"actual permitted ingestion snapshot",machine:{platform:platform(),arch:arch(),cpu:cpus()[0]?.model,host_memory:totalmem(),node:process.version,next:"16.4.0"},scope:"in-process Next route handlers with https://unit.test Requests; no socket/HTTP/browser/network measurement",inventory:{nonprospect_metadata:inventory.jobs.length,verified_GB_EU27:summary.total,employers:summary.employers,registered_enabled:readRegistry().filter(s=>s.enabled).length,unknown:summary.unknown,outside:summary.outside,stale:summary.stale,snapshot_id:summary.snapshot_id,source_checked_at:summary.checked_at,jd_coverage:0,feature_coverage:0},cold:{status:cold.status,response_ms:cold.ms,index_file_load_and_prepare_ms:indexLoadMs},warm:{samples:times.length,p50_ms:sorted[Math.floor(sorted.length*.5)],p95_ms:p95,max_ms:Math.max(...times),concurrent_cached_requests:20,concurrent_group_ms:concurrentMs,all_200:concurrent.every(r=>r.status===200),upstream_fetches:upstreamCalls},payloads:{default_page:payload(page),map:payload(map),summary:payload(summaryReply),match_page:payload(match)},matching:{processed:ranked.processed,retained:ranked.retained,complete:ranked.complete,elapsed_ms:localMs,yields,measurement:"Node algorithm surrogate, not browser responsiveness/INP or user time saved"},rss_sampled_not_peak:rss,acceptance:{warm_p95_under_500ms:p95<=500,default_50_and_256KiB:page.data.jobs.length<=50&&page.bytes.length<=262144,map_under_256KiB:map.bytes.length<=262144,no_visitor_ATS_fetch:upstreamCalls===0},limitations:["Source supply/qualification accuracy not established by synthetic fixtures","512MiB hosted combined Next+worker+OS memory and concurrency unverified","Cold index load measured separately; cold request returns503","Browser/local3003 denial honoured; no HTTP/browser/mobile/SLA claim"]};
    await writeFile(resolve(`../evidence/engineering/ENG-018_2026-10-22/performance-${mode}.json`),JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify({mode,inventory:summary.total,p95_ms:p95,page_bytes:page.bytes.length,map_bytes:map.bytes.length,upstreamCalls,rss_last:rss.at(-1)?.bytes,matching_ms:localMs}));
  }finally{if(directory){if(!resolve(directory).startsWith(resolve(process.cwd(),".local-jobs-perf-")))throw new Error("Cleanup boundary violation");await rm(directory,{recursive:true,force:true});}}
}
main().catch(error=>{console.error(error instanceof Error?error.message:"Benchmark failure");process.exitCode=1;});
