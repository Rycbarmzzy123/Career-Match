/** Bind a real completed LEG decision; never create or renew legal permission. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {digest,commonPolicyHash,policyPath,type FeedBinding} from '../src/lib/server/licensed-policy';
async function main(){
 const text=await readFile(resolve('../docs/legal/PUBLIC-RELEASE_2026-10-31/PUBLIC_FEED_POLICY.json'),'utf8'),p=JSON.parse(text);
 if(p.policy_id!=='LEG-PUBLIC-BETA-API-20261030'||p.decision!=='allow_with_conditions')throw new Error('Actual LEG public-feed decision unavailable');
 const definitions=[{id:'himalayas:public-jobs-api',provider:'himalayas',origin:'https://himalayas.app',path:'/jobs/api/search'},{id:'arbeitnow:de:job-board-api',provider:'arbeitnow',country:'DE',origin:'https://www.arbeitnow.com',path:'/api/job-board-api'},{id:'arbeitnow:gb:job-board-api',provider:'arbeitnow',country:'GB',origin:'https://www.arbeitnow.co.uk',path:'/api/job-board-api'}];
 const feeds=definitions.flatMap(f=>{const r=p.provider_records.find((r:any)=>r.source_id===f.id&&r.decision==='allow');return r?[{...f,policy_record_sha256:digest(r),refresh_seconds:86400,max_without_success_seconds:172800,max_response_bytes:r.max_response_bytes_override??p.common_caps.max_response_bytes,enabled:f.provider!=='himalayas'} as FeedBinding]:[];});
 if(!feeds.length)throw new Error('No explicitly cleared feeds');
 await writeFile('config/licensed-feeds.json',JSON.stringify({version:1,common_policy_sha256:commonPolicyHash(p),feeds},null,2)+'\n');
 await writeFile('config/public-feed-policy.reviewed.json',text);
 const dir=resolve('../evidence/engineering/PUBLIC-RELEASE_2026-10-31');await mkdir(dir,{recursive:true});
 await writeFile(resolve(dir,'POLICY_BINDING.json'),JSON.stringify({at:new Date().toISOString(),policy_path:'docs/legal/PUBLIC-RELEASE_2026-10-31/PUBLIC_FEED_POLICY.json',policy_sha256:createHash('sha256').update(text).digest('hex'),common_policy_sha256:commonPolicyHash(p),feed_ids:feeds.map(f=>f.id),private_sources_included:0},null,2)+'\n');
 console.log(JSON.stringify({bound:feeds.map(f=>f.id),private_sources_included:0}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
