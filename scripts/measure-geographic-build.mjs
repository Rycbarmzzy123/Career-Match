/** Local byte/hash audit only. Does not start a browser/server or measure HTTP/device performance. */
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const folder='../evidence/engineering/ENG-009_2026-10-18/';
const walk=path=>readdirSync(path,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(path,entry.name)):[join(path,entry.name)]);
const inspect=path=>{const bytes=readFileSync(path);return{file:path,raw:bytes.length,gzip:gzipSync(bytes,{level:9}).length,sha256:createHash('sha256').update(bytes).digest('hex')};};
const inventory=dir=>walk(dir+'/static').filter(file=>/\.(?:js|css|svg)$/.test(file)).map(inspect);
const sum=(files,key)=>files.reduce((total,file)=>total+file[key],0);
const before=inventory('.next-eng006'),after=inventory('.next-eng009');
const assets=after.filter(file=>file.file.endsWith('.svg'));
const svgSource=inspect('src/data/maps/ne-land-110m-9e0729ee.svg');
assert.equal(assets.length,1);assert.equal(assets[0].sha256,svgSource.sha256);
assert.match(assets[0].file,/static[\\/]media[\\/].+\.[a-z0-9]+\.svg$/i);
const registry=inspect('src/data/city-reference-v1.json');
const sources=['src/data/maps/ne-land-110m-9e0729ee.svg','src/data/city-reference-v1.json','src/lib/geographic-cities.ts','src/components/geographic-city-map.tsx','src/components/geographic-map-loader.tsx','src/components/city-heatmap.tsx','src/app/globals.css'].map(inspect);
const publicPath=file=>file.file.replace(/^\.next-eng(?:006|009)[\\/]/,'').replaceAll('\\','/');
const oldNames=new Set(before.map(publicPath)),newNames=after.filter(file=>!oldNames.has(publicPath(file)));
const protectedBefore=JSON.parse(readFileSync(folder+'before.json','utf8')).protected_files;
for(const entry of protectedBefore)assert.equal(inspect(entry.file).sha256,entry.sha256,'Protected upstream file changed: '+entry.file);
const mapJs=after.filter(file=>file.file.endsWith('.js')&&readFileSync(file.file,'utf8').includes('geo-city-point'));
assert.ok(mapJs.length>0,'Expected a built geographic interaction chunk');
const baselineJs=before.filter(file=>file.file.endsWith('.js'));
const result={checked_at_utc:new Date().toISOString(),before_build:readFileSync('.next-eng006/BUILD_ID','utf8').trim(),after_build:readFileSync('.next-eng009/BUILD_ID','utf8').trim(),
  method:'Local raw bytes and per-file gzip9; whole-build inventory is not route HTTP transfer, browser memory, FPS or load time',
  before:{files:before.length,raw:sum(before,'raw'),gzip:sum(before,'gzip')},after:{files:after.length,raw:sum(after,'raw'),gzip:sum(after,'gzip')},
  net_static_inventory_increase:{raw:sum(after,'raw')-sum(before,'raw'),gzip:sum(after,'gzip')-sum(before,'gzip')},
  new_or_renamed_static_assets:{files:newNames.length,raw:sum(newNames,'raw'),gzip:sum(newNames,'gzip'),paths:newNames.map(publicPath),note:'Compared by relative emitted URL path, including build-ID directories. Content-name churn includes existing frontend code; this is a conservative changed-asset inventory, not a route transfer'},
  svg:assets[0],registry,map_interaction_chunks:mapJs,
  conservative_source_composition:{files:sources,raw:sum(sources,'raw'),gzip:sum(sources,'gzip'),note:'Source compression overcount includes the entire pre-existing city-grid component and global CSS; not a browser bundle benchmark'},
  budgets:{incremental_gzip_target:100*1024,served_incremental_raw_target:0.5*1024*1024,registry_raw_target:20*1024,
    net_inventory_gzip_pass:sum(after,'gzip')-sum(before,'gzip')<=100*1024,net_inventory_raw_pass:sum(after,'raw')-sum(before,'raw')<0.5*1024*1024,registry_pass:registry.raw<=20*1024,
    conservative_source_gzip_pass:sum(sources,'gzip')<=100*1024,changed_asset_gzip_pass:sum(newNames,'gzip')<=100*1024,changed_asset_raw_pass:sum(newNames,'raw')<0.5*1024*1024},
  static_cache_contract:'SVG emitted through Next static image import at a content-hashed /_next/static/media URL; registry/interaction are hashed JS chunks. Installed Next documentation specifies immutable caching. No live response headers were inspected because browser origin remains denied. The protected no-store jobs route is unchanged.',
  protected_hashes_unchanged:protectedBefore.length,no_new_runtime_dependency:true,external_map_or_geocoder_calls:'0 by code/asset audit, not a browser network trace',map_provider_fee_eur:0,
  limitations:'CPU, RAM, GPU, FPS, actual route transfer and click/zoom/focus/narrow-screen interaction remain unmeasured/pending.'};
assert.ok(Object.entries(result.budgets).filter(([key])=>key.endsWith('_pass')).every(([,value])=>value));
writeFileSync(folder+'resources.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({...result,conservative_source_composition:{raw:sum(sources,'raw'),gzip:sum(sources,'gzip')},map_interaction_chunks:mapJs.map(({file,raw,gzip})=>({file,raw,gzip}))},null,2));
