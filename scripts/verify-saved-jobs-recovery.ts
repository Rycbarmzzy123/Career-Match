/** Compiled route + actual private facts, in process only. No HTTP or CV transmission. */
import 'next/dist/server/node-environment-baseline';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {NextRequest} from 'next/server';
import {comparePublicSnapshot} from '../src/lib/public-client';
import {extractProfile,SYNTHETIC_CV} from '../src/lib/baseline';
import type {ConsumerPage,ConsumerSummary} from '../src/lib/consumer-jobs';
import {servingAccess,readRights} from '../src/lib/server/source-rights';
import {readRegistry} from '../src/lib/server/public-registry';

async function main(){
 const build=process.argv[2]??'.next-savedjobs-20261030',require=createRequire(import.meta.url);
 let fetches=0;globalThis.fetch=async()=>{fetches++;throw new Error('No network allowed in compiled verification');};
 const {GET}=require(resolve(build,'server/app/api/jobs/route.js')).routeModule.userland;
 const headers={host:'127.0.0.1:3003','x-forwarded-host':'127.0.0.1:3003','x-forwarded-port':'3003','x-forwarded-proto':'http','x-forwarded-for':'127.0.0.1'};
 const request=(query='view=summary',extra:Record<string,string>={})=>new NextRequest('http://127.0.0.1:3003/api/jobs?'+query,{headers:{...headers,...extra}});
 assert.equal((await GET(request())).status,403);
 process.env.CAREERMATCH_SERVING_MODE='local_preview';process.env.CAREERMATCH_LOCAL_LAUNCH='loopback-v1';process.argv=['node','next','start','--hostname','127.0.0.1','--port','3003'];
 const started=performance.now(),first=await GET(request());assert.equal(first.status,200,'Cold compiled request must await the local index');
 const summary=await first.json() as ConsumerSummary;assert.ok(summary.total>0);
 const coldMs=Math.round(performance.now()-started),views=[];
 for(const view of ['map','page','match']){
  const r=await GET(request(`view=${view}&snapshot=${summary.snapshot_id}`));assert.equal(r.status,200);
  const data=await r.json();assert.equal(view==='map'?data.eligible:data.total,summary.total);views.push({view,status:r.status});
 }
 let pages=0,lastProgress=0;const profile=extractProfile(SYNTHETIC_CV);profile.confirmed_by_user=true;
 const result=await comparePublicSnapshot(profile,summary,{signal:new AbortController().signal,progress:done=>{lastProgress=done;},page:async offset=>{
  pages++;const r=await GET(request(`view=match&snapshot=${summary.snapshot_id}&offset=${offset}&limit=200`));assert.equal(r.status,200);const data=await r.json() as ConsumerPage;assert.ok(data.jobs.every(j=>j.country_status==='in_scope'&&j.availability==='current'&&j.jd===''));return data;
 },yield:async()=>{}});
 assert.equal(result.processed,summary.total);assert.equal(result.retained,summary.total);assert.equal(result.matches.length,summary.total);assert.equal(lastProgress,summary.total);assert.equal(new Set(result.matches.map(m=>m.job.job_id)).size,summary.total);
 assert.ok(result.matches.every(m=>m.job.jd===''&&m.unknowns.length>0));
 const deniedHeaders:Record<string,string>[]=[{origin:'http://outside.invalid:3003'},{'x-forwarded-host':'outside.invalid'},{'x-forwarded-for':'203.0.113.1'}];
 for(const extra of deniedHeaders)assert.equal((await GET(request('view=summary',extra))).status,403);
 const access=servingAccess(readRegistry(),readRights());assert.equal(access.allowed.length,1);assert.ok(access.allowed.every(s=>s.ats==='official_html'));
 assert.equal(fetches,0);
 const report={at:new Date().toISOString(),method:'Compiled production route invoked with installed NextRequest, trusted loopback env/argv fixture and actual reviewed private facts; not a browser/live-server HTTP check',build_id:(await readFile(resolve(build,'BUILD_ID'),'utf8')).trim(),first_request_status:first.status,cold_local_load_ms:coldMs,views,summary_total:summary.total,compared:result.processed,retained:result.retained,unique_results:new Set(result.matches.map(m=>m.job.job_id)).size,match_pages:pages,active_sources:access.allowed.length,legacy_expired_sources_reenabled:0,checked_at:summary.checked_at,expires_at:summary.expires_at,outside:summary.outside,unknown:summary.unknown,synthetic_profile_only:true,CV_or_profile_transmitted:false,real_rows_or_raw_HTML_saved_in_evidence:false,upstream_fetches:fetches,denial_controls:'PASS'};
 await writeFile(resolve('../evidence/engineering/SAVED-JOBS-RECOVERY_2026-10-30/compiled-check.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}
main().catch(error=>{console.error(error instanceof Error?error.message:'Verification failed');process.exitCode=1;});
