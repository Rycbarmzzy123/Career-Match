/* Actual compiled route + licensed cache. Synthetic Request/profile only; no HTTP or browser. */
require('next/dist/server/node-environment-baseline');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function main(){
 const build=process.argv[2]||'.next-local-licensed',out=path.resolve(process.argv[3]||'../evidence/engineering/PUBLIC-RELEASE_2026-10-31');let fetches=0;global.fetch=async()=>{fetches++;throw Error('No network permitted in native verification');};
 process.env.CAREERMATCH_FEED_MODE='licensed_public';process.env.CAREERMATCH_STORAGE_DRIVER='filesystem';process.env.CAREERMATCH_SERVING_MODE='public_noncommercial';delete process.env.CAREERMATCH_PUBLIC_RELEASE_CONFIRMED;delete process.env.CAREERMATCH_PRIVACY_VERIFIED;
 const {GET}=require(path.resolve(build,'server/app/api/jobs/route.js')).routeModule.userland,{GET:health}=require(path.resolve(build,'server/app/api/health/route.js')).routeModule.userland,{NextRequest}=require('next/server');
 const headers={host:'127.0.0.1:3003','x-forwarded-host':'127.0.0.1:3003','x-forwarded-port':'3003','x-forwarded-proto':'http','x-forwarded-for':'127.0.0.1'},req=(query='view=summary',extra={})=>new NextRequest('http://127.0.0.1:3003/api/jobs?'+query,{headers:{...headers,...extra}});
 for(const mode of [undefined,'unknown']){if(mode===undefined)delete process.env.CAREERMATCH_FEED_MODE;else process.env.CAREERMATCH_FEED_MODE=mode;const r=await GET(req());assert.equal(r.status,503);assert.equal((await r.json()).code,'FEED_MODE_REQUIRED');assert.equal((await health()).status,503);}
 process.env.CAREERMATCH_FEED_MODE='licensed_public';
 assert.equal((await GET(req())).status,503,'Unconfigured public release stays closed');
 process.env.CAREERMATCH_SERVING_MODE='local_preview';process.env.CAREERMATCH_LOCAL_LAUNCH='loopback-v1';process.argv=['node','next','start','--hostname','127.0.0.1','--port','3003'];
 const {licensedFeeds}=await import('../src/lib/server/licensed-policy.ts'),bindings=licensedFeeds().feeds;
 const firstStart=performance.now(),first=await GET(req());assert.equal(first.status,200);const summary=await first.json(),cold=Math.round(performance.now()-firstStart);assert.ok(summary.total>=1000);assert.equal(summary.boards.length,bindings.length);assert.ok(summary.boards.every(b=>bindings.some(f=>f.id===b.source_id&&f.provider===b.provider)));
 assert.equal((await GET(req('view=summary',{origin:'http://127.0.0.1:3003'}))).status,200,'Original same-origin authority survives framework normalization');
 assert.equal((await GET(req('view=summary',{origin:'https://untrusted.example'}))).status,403);
 const seen=new Set(),sourceIds=new Set(),warm=[];let pages=0;
 const {comparePublicSnapshot}=await import('../src/lib/public-client.ts'),{extractProfile,SYNTHETIC_CV}=await import('../src/lib/baseline.ts');
 const profile=extractProfile(SYNTHETIC_CV);profile.confirmed_by_user=true;
 const comparison=await comparePublicSnapshot(profile,summary,{signal:new AbortController().signal,progress:()=>{},yield:async()=>{},page:async offset=>{const r=await GET(req(`view=match&snapshot=${summary.snapshot_id}&offset=${offset}&limit=50`));assert.equal(r.status,200);const body=await r.json();assert.ok(body.jobs.length<=50);for(const j of body.jobs){assert.ok(['arbeitnow','official_html'].includes(j.source));assert.equal(j.jd,'');assert.equal(j.country_status,'in_scope');assert.ok(j.source_credit_url);assert.ok(!('freshness_basis_at'in j));seen.add(j.job_id);sourceIds.add(j.source_id);}pages++;return body;}});
 assert.equal(comparison.processed,summary.total);assert.equal(comparison.retained,summary.total);assert.equal(seen.size,summary.total);
 const pilot=await(await GET(req('view=pilot'))).json();assert.deepEqual(pilot.cities.map(c=>c.id),['mannheim','manchester']);
 const mapReq=`view=map&snapshot=${summary.snapshot_id}`;const map=await(await GET(req(mapReq))).json();assert.equal(map.eligible,summary.total);assert.equal(map.mapped+map.unmapped,map.eligible);
 const city=pilot.cities.find(c=>c.id==='mannheim'),metro=await(await GET(req(`view=metro&snapshot=${summary.snapshot_id}&metro=rhein-neckar`))).json(),cityPage=await(await GET(req(`view=page&snapshot=${summary.snapshot_id}&pilot=mannheim&area=city&work_mode=all`))).json();
 const counts=[city.city_inventory,map.city_groups.find(c=>c.name==='Mannheim')?.count,map.cities.find(c=>c.reference.city==='Mannheim')?.count,metro.places.find(c=>c.name==='Mannheim')?.count,cityPage.total];assert.ok(city.city_inventory>1);assert.ok(counts.every(n=>n===counts[0]),'Inventory, group, global map, metro map and city page reconcile');
 const sourceCounts=summary.boards.map(b=>({id:b.source_id,name:b.company,jobs:b.eligible_posts}));
 for(let i=0;i<30;i++){const before=performance.now(),r=await GET(req(i%2?mapReq:'view=summary'));assert.equal(r.status,200);await r.text();warm.push(performance.now()-before);}
 warm.sort((a,b)=>a-b);const p95=warm[Math.ceil(warm.length*.95)-1];assert.ok(p95<=500);
 assert.equal((await GET(req('view=summary',{'x-forwarded-for':'203.0.113.1'}))).status,403);
 assert.equal((await GET(req('view=page&snapshot='+summary.snapshot_id+'&limit=51'))).status,400);
 assert.equal((await GET(req('view=match&snapshot='+summary.snapshot_id+'&cv=SYNTHETIC_PRIVATE'))).status,400);
 process.argv=['node','next','start','--hostname','0.0.0.0','--port','3003'];assert.equal((await GET(req())).status,503);
 assert.equal(fetches,0);
 const result={at:new Date().toISOString(),mode:'LOCAL_LICENSED',build_directory:build,build_id:fs.readFileSync(path.join(build,'BUILD_ID'),'utf8').trim(),method:'In-process compiled GET + installed NextRequest + actual licensed cache; not a live HTTP/browser test',first_status:first.status,cold_ms:cold,valid_jobs:summary.total,compared:comparison.processed,retained:comparison.retained,unique_results:seen.size,match_pages:pages,rows_per_page_max:50,warm_query_p95_ms:Math.round(p95*100)/100,warm_samples:warm.length,pilots:pilot.cities,city_reconciliation:{inventory:counts[0],city_group:counts[1],global_map:counts[2],metro_map:counts[3],city_page:counts[4]},sources:sourceCounts,public_release_without_operator:'503',non_loopback_runtime:'503',conflicting_local_client:'403',forbidden_CV_query:'400',private_legacy_sources_served:0,upstream_requests_during_reads:fetches,real_CV_used:false,CV_or_profile_transmitted:false,browser_acceptance:'PENDING'};
 fs.writeFileSync(path.join(out,'LOCAL_COMPILED_CHECK.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Native check failed');process.exitCode=1;});
