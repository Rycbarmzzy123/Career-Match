/** Product background refresh, not a Codex automation. No candidate input is accepted. */
import {mkdir,open,readFile,writeFile,unlink,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {licensedFeeds,blockedCooldownActive} from '../src/lib/server/licensed-policy';
import {licensedStore,feedFile,readFeed,writeFeed} from '../src/lib/server/licensed-store';
import {ingestLicensedFeed} from '../src/lib/server/licensed-ingestion';
import {feedRowTime} from '../src/lib/server/feed-freshness';
async function main(){
 const dir=licensedStore();await mkdir(dir,{recursive:true});const file=join(dir,'worker.lock');let lock;
 try{lock=await open(file,'wx');}catch{throw new Error('A public-feed worker lock already exists; verify its recorded process before recovery');}
 await lock.writeFile(JSON.stringify({pid:process.pid,root:process.cwd(),started_at:new Date().toISOString()}));await lock.close();let stopping=false;
 process.once('SIGTERM',()=>{stopping=true;});process.once('SIGINT',()=>{stopping=true;});
 try{do{
  const policy=licensedFeeds(),active=new Set(policy.feeds.map(f=>feedFile(f,dir)));
  for(const name of await readdir(dir))if(/^[a-f0-9]{64}\.json$/.test(name)&&!active.has(join(dir,name)))await unlink(join(dir,name));
  for(const f of policy.feeds){
   if(stopping)break;let old=await readFeed(f);
   if(old){const n=old.jobs.length,m=old.location_exclusions?.length??0;old.jobs=old.jobs.filter(j=>(!j.expires_at||Date.parse(j.expires_at)>Date.now())&&Date.now()-feedRowTime(j)<f.max_without_success_seconds*1000);if(old.location_exclusions)old.location_exclusions=old.location_exclusions.filter(j=>Date.now()-Date.parse(j.checked_at)<f.max_without_success_seconds*1000&&(!j.expires_at||Date.parse(j.expires_at)>Date.now()));if(old.jobs.length!==n||(old.location_exclusions?.length??0)!==m)await writeFeed(f,old);}
   if(blockedCooldownActive(old))continue;
   if(!old||Date.parse(old.next_check_at)<=Date.now())old=await ingestLicensedFeed(f,200);
  }
  // AI title vectors for new or changed jobs (public titles only). A failure here never blocks job refresh.
  if(!stopping)try{const {embedJobs}=await import('./embed-jobs');const r=await embedJobs();if(r.computed)console.log(JSON.stringify(r));}catch(e){console.error(JSON.stringify({event:'job_vectors_failed',at:new Date().toISOString(),error:String((e as Error)?.message??e).slice(0,200)}));}
  await writeFile(join(dir,'worker-status.json'),JSON.stringify({at:new Date().toISOString(),pid:process.pid,active_public_feeds:policy.feeds.length,legacy_private_feeds:0,refresh_seconds:86400}));
  if(process.argv.includes('--once')||stopping)break;await new Promise(r=>setTimeout(r,60000));
 }while(!stopping);}finally{await unlink(file).catch(()=>{});}
}
main().catch(()=>{console.error(JSON.stringify({event:'public_feed_worker_stopped',at:new Date().toISOString(),candidate_data_logged:false}));process.exitCode=1;});
