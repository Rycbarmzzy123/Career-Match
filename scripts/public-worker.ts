/** Product ingestion cadence, independent of visitor requests; not a Codex automation. */
import {mkdir,open,readFile,writeFile,unlink} from "node:fs/promises";
import {join} from "node:path";
import {createPublicIngestor} from "../src/lib/server/public-ingestion";
import {publicStorePath,readRegistry,readSuppressions} from "../src/lib/server/public-registry";
import {readRights,evaluatePermission} from "../src/lib/server/source-rights";
import {readPublicSnapshot,writePublicSnapshot} from "../src/lib/server/public-store";
import {readOneOffSnapshot} from "../src/lib/server/oneoff-job-store";

let stage="startup";
async function main(){
  const directory=publicStorePath(),lockPath=join(directory,"worker.lock");await mkdir(directory,{recursive:true});
  let lock;
  try{lock=await open(lockPath,"wx");}catch(error){
    if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;
    const prior=JSON.parse(await readFile(lockPath,"utf8"));
    try{process.kill(prior.pid,0);console.log("Existing metadata worker remains active");return;}catch{}
    await unlink(lockPath);lock=await open(lockPath,"wx");
  }
  await lock.writeFile(JSON.stringify({pid:process.pid,root:process.cwd(),started_at:new Date().toISOString()}));await lock.close();
  const stop=()=>{void unlink(lockPath).finally(()=>process.exit(0));};process.once("SIGINT",stop);process.once("SIGTERM",stop);
  try{do{
    // TTL/revocation cleanup only. This never fetches or schedules the one-off source.
    await readOneOffSnapshot(directory);
    stage="read_configuration";const registry=readRegistry(),previous=await readPublicSnapshot(directory),initialRights=readRights();
    const privateCount=registry.filter(s=>evaluatePermission(initialRights,s,"private_eng").allow).length;
    await writeFile(join(directory,"worker-status.json"),JSON.stringify({pid:process.pid,last_tick:new Date().toISOString(),phase:privateCount?"checking_permitted_sources":"permissions_unavailable",rights_sha256:initialRights.sha256,acquisition_allowed_sources:registry.filter(s=>evaluatePermission(initialRights,s,"private_acquisition").allow).length,private_eng_allowed_sources:privateCount,snapshot_preserved:true},null,2));
    if(!initialRights.manifest||!privateCount){if(process.argv.includes("--once"))break;await new Promise(resolve=>setTimeout(resolve,60000));continue;}
    stage="permitted_ingestion";const ingestor=createPublicIngestor(registry);
    const snapshot=await ingestor.run(previous);
    // Re-read controls after network I/O: an in-flight refresh cannot resurrect a takedown.
    const rights=readRights(),currentRegistry=readRegistry(),allowed=new Set(currentRegistry.filter(s=>evaluatePermission(rights,s,"private_eng").allow).map(s=>s.source_id)),suppressed=new Set([...readSuppressions(),...(rights.manifest?.deny.posts??[])]);
    snapshot.jobs=snapshot.jobs.filter(j=>allowed.has(j.source_id)&&!suppressed.has(j.source_id)&&!suppressed.has(j.employer_id)&&!suppressed.has(j.job_id));snapshot.suppressed_ids=[...suppressed];snapshot.policy_version="LEG009:"+rights.sha256;
    if(snapshot.snapshot_id!==previous?.snapshot_id||JSON.stringify(snapshot.suppressed_ids)!==JSON.stringify(previous?.suppressed_ids)){stage="snapshot_write";await writePublicSnapshot(snapshot,directory);}
    await writeFile(join(directory,"worker-status.json"),JSON.stringify({pid:process.pid,last_tick:new Date().toISOString(),snapshot_id:snapshot.snapshot_id,sources:snapshot.sources.length,posts:snapshot.jobs.length,rights_sha256:rights.sha256,acquisition_allowed_sources:currentRegistry.filter(s=>evaluatePermission(rights,s,"private_acquisition").allow).length,private_eng_allowed_sources:allowed.size,cadence:"startup + 60s due-source checks; each source >=15min"},null,2));
    console.log(JSON.stringify({event:"metadata_cycle",at:snapshot.checked_at,sources:snapshot.sources.length,posts:snapshot.jobs.length}));
    if(process.argv.includes("--once"))break;
    await new Promise(resolve=>setTimeout(resolve,60000));
  }while(true);}finally{await unlink(lockPath).catch(()=>{});}
}
main().catch(async(error)=>{const code=typeof error?.code==="string"&&/^[A-Z0-9_]{1,40}$/.test(error.code)?error.code:error?.name==="ZodError"?"CONFIG_SCHEMA":"UNCLASSIFIED";const report={at:new Date().toISOString(),pid:process.pid,stage,code};try{await writeFile(join(publicStorePath(),"worker-error.json"),JSON.stringify(report,null,2));}catch{}console.error(JSON.stringify({event:"worker_stopped",...report}));process.exitCode=1;});
