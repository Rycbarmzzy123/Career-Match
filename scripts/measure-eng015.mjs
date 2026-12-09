/** Local build/source audit only. No HTTP requests, browser or device benchmark. */
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const folder='../evidence/engineering/ENG-015_2026-10-21/';
const readJSON=file=>JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
const inventory=root=>readdirSync(root,{withFileTypes:true}).flatMap(entry=>{
  const file=join(root,entry.name);if(entry.isDirectory())return inventory(file);
  const b=readFileSync(file);return[{path:file,raw:b.length,gzip:gzipSync(b).length,sha256:hash(file)}];
});
const before=readJSON(folder+'baseline-resources.json'),after=inventory('.next-eng015-final/static');
const sum=(rows,key)=>rows.reduce((total,row)=>total+row[key],0);
const old=inventory('.next-language-filter-20261020/static');
const publicName=file=>relative(file.startsWith('.next-eng015-final')?'.next-eng015-final':'.next-language-filter-20261020',file).split('\\').join('/');
const oldHashes=new Map(old.map(row=>[publicName(row.path),row.sha256]));
const changed=after.filter(row=>oldHashes.get(publicName(row.path))!==row.sha256);
const baseline=readJSON(folder+'baseline-hashes.json').map(row=>({...row,path:row.path.replaceAll('\\','/')}));
const allowed=new Set(['src/lib/map-camera.ts','src/components/geographic-city-map.tsx','src/components/geographic-map-loader.tsx','src/components/city-heatmap.tsx','src/app/globals.css','src/components/geographic-city-map.test.ts','src/components/city-heatmap.test.ts','tsconfig.json','next-env.d.ts','README.md','scripts/start-local-preview.cjs']);
const comparison=baseline.map(row=>({...row,after:hash(row.path),changed:row.sha256!==hash(row.path)}));
for(const row of comparison)assert.ok(!row.changed||allowed.has(row.path),'Unexpected source change: '+row.path);
for(const path of ['package.json','pnpm-lock.yaml','src/components/candidate-session.tsx','src/components/workspace-shell.tsx','src/lib/baseline.ts','src/lib/profile-details.ts','src/lib/language-keywords.ts','src/data/language-keywords.json','config/boards.json','src/lib/server/greenhouse.ts','src/data/city-reference-v1.json','src/data/maps/ne-land-110m-9e0729ee.svg'])assert.equal(hash(path),baseline.find(r=>r.path===path)?.sha256,'Protected baseline changed: '+path);
const interaction=after.filter(row=>row.path.endsWith('.js')&&readFileSync(row.path,'utf8').includes('geo-city-point'));
assert.ok(interaction.length);
const result={checked_at:new Date().toISOString(),baseline_build:before.build,after_build:readFileSync('.next-eng015-final/BUILD_ID','utf8').trim(),method:'Entire static build inventory; per-file raw/gzip default level 6, same as captured baseline. Not route transfer, device memory, FPS, load time or observed network.',
  before:{raw:before.raw,gzip:before.gzip,files:before.files.length},after:{raw:sum(after,'raw'),gzip:sum(after,'gzip'),files:after.length},
  net_delta:{raw:sum(after,'raw')-before.raw,gzip:sum(after,'gzip')-before.gzip},changed_or_new_assets:{raw:sum(changed,'raw'),gzip:sum(changed,'gzip'),files:changed.map(row=>({...row,path:publicName(row.path)}))},interaction_chunks:interaction,
  new_dependencies:0,new_external_map_geocoder_requests:'0 by code/asset inspection; browser traffic unobserved',new_provider_fee_eur:0,
  protected_source_files:comparison.filter(row=>!allowed.has(row.path)).length,source_comparison:comparison};
writeFileSync(folder+'resources.json',JSON.stringify(result,null,2));
writeFileSync(folder+'source-comparison.json',JSON.stringify(comparison,null,2));
console.log(JSON.stringify({build:result.after_build,net_delta:result.net_delta,changed_assets:{raw:result.changed_or_new_assets.raw,gzip:result.changed_or_new_assets.gzip},protected:result.protected_source_files,interaction}));
