/* Compiled application and bundled seeds only. Synthetic profile, no HTTP, browser or provider requests. */
require('next/dist/server/node-environment-baseline');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function main(){
 const root=path.resolve(__dirname,'..');process.chdir(root);const store=require('./portable-seed.cjs').seed(root);let requests=0;global.fetch=async()=>{requests++;throw Error('No network allowed in verification');};
 Object.assign(process.env,{CAREERMATCH_FEED_MODE:'licensed_public',CAREERMATCH_STORAGE_DRIVER:'filesystem',CAREERMATCH_PUBLIC_FEED_STORE:store,CAREERMATCH_SERVING_MODE:'standalone',CAREERMATCH_STANDALONE_RUN:'1'});
 const build=process.env.CAREERMATCH_BUILD_DIR||'.next',{GET}=require(path.join(root,build,'server/app/api/jobs/route.js')).routeModule.userland,{NextRequest}=require('next/server');
 const req=q=>new NextRequest('http://127.0.0.1:3003/api/jobs?'+q);
 const first=await GET(req('view=summary'));assert.equal(first.status,200);const summary=await first.json();assert.ok(summary.total>0,'No valid bundled jobs remain: refresh the source snapshots before verification');
 const {licensedFeeds}=await import('../src/lib/server/licensed-policy.ts');const bindings=licensedFeeds().feeds,bySource=new Map(bindings.map(f=>[f.id,f]));
 assert.ok(bindings.length>0);assert.equal(summary.boards.length,bindings.length);assert.ok(summary.boards.every(b=>bySource.get(b.source_id)?.provider===b.provider));
 const {extractProfile,SYNTHETIC_CV}=await import('../src/lib/baseline.ts'),{comparePublicSnapshot}=await import('../src/lib/public-client.ts');const p=extractProfile(SYNTHETIC_CV);p.confirmed_by_user=true;let pages=0;
 const compared=await comparePublicSnapshot(p,summary,{signal:new AbortController().signal,progress:()=>{},yield:async()=>{},page:async offset=>{const r=await GET(req(`view=match&snapshot=${summary.snapshot_id}&offset=${offset}&limit=50`));assert.equal(r.status,200);const d=await r.json();assert.ok(d.jobs.length<=50);assert.ok(d.jobs.every(j=>bySource.get(j.source_id)?.provider===j.source&&j.jd===''&&/^https:\/\//.test(j.source_credit_url)&&j.source_credit_name&&/^https:\/\//.test(j.source_url)));pages++;return d;}});
 assert.equal(compared.processed,summary.total);assert.equal(compared.retained,summary.total);assert.equal(new Set(compared.matches.map(m=>m.job.job_id)).size,summary.total);
 const pilot=await(await GET(req('view=pilot'))).json();assert.deepEqual(pilot.cities.map(c=>c.id),['mannheim','manchester']);
 const map=await(await GET(req('view=map&snapshot='+summary.snapshot_id))).json();assert.equal(map.mapped+map.unmapped,summary.total);
 const reconciliation=[];
 for(const city of pilot.cities){
  const id=city.id==='mannheim'?'2873891':'2643123',metro=city.id==='mannheim'?'rhein-neckar':'manchester';
  const get=async query=>{const response=await GET(req(query+'&snapshot='+summary.snapshot_id));assert.equal(response.status,200);return response.json();};
  const metroView=await get('view=metro&metro='+metro),cityPage=await get('view=page&city='+encodeURIComponent('mapped:'+id)),inventoryPage=await get('view=page&pilot='+city.id+'&area=city&work_mode=all');
  const counts={inventory:city.city_inventory,city_group:map.city_groups.find(c=>c.name===city.name)?.count??0,global_map:map.cities.find(c=>c.reference.id===id)?.count??0,metro_map:metroView.places.find(c=>c.id===id)?.count??0,city_page:cityPage.total,inventory_page:inventoryPage.total};
  assert.ok(Object.values(counts).every(n=>n===counts.inventory),city.name+' counts differ: '+JSON.stringify(counts));reconciliation.push({city:city.id,...counts});
 }
 assert.equal((await GET(req('view=page&snapshot='+summary.snapshot_id+'&limit=51'))).status,400);assert.equal((await GET(req('view=match&snapshot='+summary.snapshot_id+'&cv=SYNTHETIC_CANARY'))).status,400);
 for(const name of ['public/parsers/pdf.worker.mjs','public/parsers/mammoth.browser.min.js','public/maplibre/maplibre-gl-worker.mjs','maps-data/manchester.pmtiles','maps-data/rhein-neckar.pmtiles'])assert.ok(fs.existsSync(name));
 assert.equal(requests,0);console.log(JSON.stringify({at:new Date().toISOString(),build_id:fs.readFileSync(path.join(build,'BUILD_ID'),'utf8').trim(),mode:'standalone',valid_jobs:summary.total,processed:compared.processed,retained:compared.retained,pages,pilots:pilot.cities,city_reconciliation:reconciliation,sources:summary.boards.map(b=>({id:b.source_id,provider:b.provider,checked_at:b.checked_at,valid_jobs:b.eligible_posts})),provider_requests:requests,private_sources:0,synthetic_profile:true,browser_test:'PENDING',method:'Compiled route in process; package source and package seed only'}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
