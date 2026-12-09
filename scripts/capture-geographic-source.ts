/** One bounded public-feed check and protected-file baseline; no candidate data. */
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import {jobsService} from "../src/lib/server/greenhouse";
import {aggregateCityDensity} from "../src/lib/city-density";
const folder="../evidence/engineering/ENG-009_2026-10-18/";
const walk=(path:string):string[]=>readdirSync(path,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(path,entry.name)):[join(path,entry.name)]);
async function main(){
  mkdirSync(folder,{recursive:true});
  const protectedPaths=["src/lib/baseline.ts","src/lib/profile-details.ts","src/components/profile-editor.tsx","src/lib/cv-file.ts","src/lib/server/greenhouse.ts","src/app/api/jobs/route.ts","config/boards.json","src/components/candidate-session.tsx","next.config.ts","pnpm-lock.yaml"];
  const hashes=protectedPaths.map(file=>({file,sha256:createHash("sha256").update(readFileSync(file)).digest("hex")}));
  const files=walk(".next-eng006/static").filter(file=>/\.(?:js|css)$/.test(file)).map(file=>{const bytes=readFileSync(file);return{file,raw:bytes.length,gzip:gzipSync(bytes,{level:9}).length};});
  writeFileSync(folder+"before.json",JSON.stringify({checked_at:new Date().toISOString(),build_id:readFileSync(".next-eng006/BUILD_ID","utf8").trim(),protected_files:hashes,static_files:files,total_raw:files.reduce((sum,f)=>sum+f.raw,0),total_gzip:files.reduce((sum,f)=>sum+f.gzip,0),scope:"Whole static build inventory, not a measured route HTTP transfer"},null,2));
  const feed=await jobsService().get(true);
  const records=feed.jobs.map(({job_id,board_token,company,title,location,source_url,availability,fetched_at,validated_at})=>({job_id,board_token,company,title,location,source_url,availability,fetched_at,validated_at}));
  const density=aggregateCityDensity(feed);
  writeFileSync(folder+"source-check.json",JSON.stringify({checked_at:feed.checked_at,status:feed.status,snapshot_id:feed.snapshot_id,boards:feed.boards,records,city_groups:density.cities.map(({name,count,jobs})=>({name,count,locations:[...new Set(jobs.map(job=>job.location))]})),totals:density.totals},null,2));
  console.log(JSON.stringify({checked_at:feed.checked_at,status:feed.status,totals:density.totals,cities:density.cities.length,before_static_gzip:files.reduce((sum,f)=>sum+f.gzip,0)},null,2));
  if(feed.status==="unavailable")process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
