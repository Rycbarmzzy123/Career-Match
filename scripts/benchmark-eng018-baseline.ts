/** Fresh pre-change synthetic baseline. No source API, browser or participant requests. */
import {writeFileSync} from "node:fs";
import {gzipSync} from "node:zlib";
import os from "node:os";
import {createJobsService} from "../src/lib/server/greenhouse";
const boards=Array.from({length:5},(_,i)=>({token:`synthetic${i}`,company:"[SYNTHETIC]"}));
let upstreamCalls=0;
const service=createJobsService(boards,{fetcher:async(url)=>{
  upstreamCalls++;const token=new URL(url).pathname.split("/")[3];
  const jobs=Array.from({length:2000},(_,i)=>({id:i+1,internal_job_id:i+1,title:"[SYNTHETIC] Engineer",location:{name:"Berlin, Berlin, Germany"},absolute_url:`https://job-boards.greenhouse.io/${token}/jobs/${i+1}`,content:"[SYNTHETIC] Python. German C1 required. ".repeat(12),updated_at:"2026-10-22T00:00:00Z"}));
  return Response.json({jobs,meta:{total:jobs.length}});
}});
async function main(){
await service.get();upstreamCalls=0;
const began=performance.now();const reads=await Promise.all(Array.from({length:20},()=>service.get()));
const bytes=Buffer.from(JSON.stringify(reads[0]));
const report={checked_at:new Date().toISOString(),label:"[SYNTHETIC] fresh old-code baseline, not current inventory or HTTP/browser latency",machine:{platform:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model,node:process.version},jobs:10000,concurrent_reads:20,duration_ms:performance.now()-began,upstream_fetcher_calls_during_reads:upstreamCalls,raw_json_bytes:bytes.length,gzip_bytes:gzipSync(bytes).length,rss_sampled_not_peak:process.memoryUsage().rss,full_jds:reads[0].jobs.filter(j=>j.jd).length,production_registry_cap_before:25};
writeFileSync("../evidence/engineering/ENG-018_2026-10-22/performance-baseline.json",JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
