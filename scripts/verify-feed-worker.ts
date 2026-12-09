/** [SYNTHETIC] Execute the real Node worker in an isolated store; intercept every upstream request. */
import {mkdtemp,writeFile,readFile,rm,unlink} from 'node:fs/promises';
import {resolve,join,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {licensedFeeds} from '../src/lib/server/licensed-policy';
import {writeFeed,readFeed} from '../src/lib/server/licensed-store';
import {projectOfficial} from '../src/lib/server/official-facts';
async function main(){
 const dir=await mkdtemp(join(process.cwd(),'.worker-fixture-')),previous=process.env.CAREERMATCH_PUBLIC_FEED_STORE;process.env.CAREERMATCH_PUBLIC_FEED_STORE=dir;
 try{
  const feeds=licensedFeeds().feeds,feed=feeds.find(f=>f.adapter==='aldi')!,stamp=new Date().toISOString(),calls=join(dir,'synthetic-calls.ndjson');
  const make=(id:string)=>projectOfficial(feed,{sourceId:id,title:'[SYNTHETIC] Old',sourceUrl:`https://jobs.aldi-sued.de/Karriere/job/Mannheim-Synthetic/${id}/`,location:'Mannheim, BW, DE, 68159',jobCategory:'employment',workMode:'unknown'},stamp)!;
  for(const f of feeds)await writeFeed(f,{version:1,feed_id:f.id,policy_record_sha256:f.policy_record_sha256,checked_at:stamp,last_success_at:stamp,complete:true,status:'current',http_status:200,next_check_at:new Date(Date.now()+86400000).toISOString(),requests:0,received:0,duplicates:0,invalid:0,jobs:[]});
  const initial=(await readFeed(feed))!;initial.next_check_at=new Date(Date.now()-1000).toISOString();initial.jobs=[make('100'),make('999'),{...make('888'),expires_at:new Date(Date.now()-1000).toISOString()}];await writeFeed(feed,initial);
  const html='<table id="searchresults">'+['100','101'].map(id=>`<tr><td><a class="jobTitle-link" href="/Karriere/job/Mannheim-Synthetic/${id}/">[SYNTHETIC] Changed ${id}</a></td><td class="colLocation">Mannheim, BW, DE, 68159</td></tr>`).join('')+'</table><div class="pagination">Ergebnisse 1 – 2 von 2 Seite 1 von 1</div>';
  const hook=join(dir,'synthetic-fetch.mjs');await writeFile(hook,`import fs from 'node:fs';globalThis.fetch=async(url,options)=>{if(String(url)!==${JSON.stringify(new URL(feed.path,feed.origin).href)})throw Error('Unexpected source in synthetic worker');fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({synthetic:true,method:options?.method})+'\\n');return new Response(${JSON.stringify(html)});};`);
  const run=()=>spawnSync(process.execPath,['--import',pathToFileURL(hook).href,'--import','tsx',resolve('scripts/licensed-worker.ts'),'--once'],{cwd:process.cwd(),env:{...process.env,CAREERMATCH_STORAGE_DRIVER:'filesystem'},windowsHide:true,encoding:'utf8',timeout:20000});
  const first=run();assert.equal(first.status,0,first.stderr);let state=(await readFeed(feed))!;assert.deepEqual(state.jobs.map(j=>j.post_id),['100','101']);assert.ok(state.jobs.every(j=>j.title.includes('Changed')));
  const count=async()=>{try{return(await readFile(calls,'utf8')).trim().split('\\n').filter(Boolean).length;}catch{return 0;}};assert.equal(await count(),1);
  const second=run();assert.equal(second.status,0,second.stderr);assert.equal(await count(),1,'Restart respects next_check_at');
  state.jobs[1].validated_at=new Date(Date.now()-172800001).toISOString();await writeFeed(feed,state);const third=run();assert.equal(third.status,0,third.stderr);state=(await readFeed(feed))!;assert.equal(state.jobs.length,1);assert.equal(await count(),1,'Expiry cleanup does not trigger a source refresh');
  await writeFile(join(dir,'worker.lock'),JSON.stringify({pid:process.pid,root:process.cwd(),started_at:stamp}));const duplicate=run();assert.notEqual(duplicate.status,0);assert.equal(await count(),1);await unlink(join(dir,'worker.lock'));
  const report={at:new Date().toISOString(),synthetic:true,real_worker_process:true,active_feeds:feeds.length,source_network_requests:0,intercepted_fixture_requests:1,due_refresh_add_change_remove:'PASS',restart_schedule:'PASS',row_and_declared_expiry:'PASS',singleton:'PASS',candidate_data_used:false};
  const out=resolve(process.argv[2]??'../evidence/engineering/SAVED-JOBS-STARTUP_2026-11-01/RUN_2026-11-02/WORKER_CHECK.json');await writeFile(out,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
 }finally{if(previous===undefined)delete process.env.CAREERMATCH_PUBLIC_FEED_STORE;else process.env.CAREERMATCH_PUBLIC_FEED_STORE=previous;assert.ok(resolve(dir).startsWith(resolve(process.cwd())+sep+'.worker-fixture-'));await rm(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
