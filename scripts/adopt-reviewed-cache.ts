/** Rebind already lawfully acquired minimal facts after a current same-source review; never advance freshness. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {licensedFeeds} from '../src/lib/server/licensed-policy';
import {feedFile,writeFeed,type FeedSnapshot} from '../src/lib/server/licensed-store';
async function main(){
 const changes=[];for(const feed of licensedFeeds().feeds){
  if(feed.provider!=='arbeitnow')continue;let data:FeedSnapshot;try{data=JSON.parse(await readFile(feedFile(feed),'utf8'));}catch{continue;}
  if(data.policy_record_sha256===feed.policy_record_sha256)continue;
  if(data.feed_id!==feed.id||!data.last_success_at||Date.now()-Date.parse(data.last_success_at)>feed.max_without_success_seconds*1000||data.jobs.some(j=>j.source!=='arbeitnow'||j.source_id!==feed.id||j.jd!==''||j.source_credit_url!=='https://www.arbeitnow.com'||!j.source_url.startsWith('https://')))throw new Error('Existing facts are outside the current reviewed same-source scope');
  const prior=data.policy_record_sha256;data.policy_record_sha256=feed.policy_record_sha256;await writeFeed(feed,data);
  changes.push({source:feed.id,previous_record_sha256:prior,current_record_sha256:data.policy_record_sha256,rows:data.jobs.length,original_checked_at:data.checked_at,original_last_success_at:data.last_success_at,freshness_advanced:false});
 }
 const dir=resolve('../evidence/engineering/PUBLIC-RELEASE_2026-10-31');await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'CURRENT_REVIEW_CACHE_ADOPTION.json'),JSON.stringify({at:new Date().toISOString(),scope:'Same licensed Arbeitnow minimal fields under actual current allow record; no legacy/private data',changes},null,2)+'\n');console.log(JSON.stringify({adopted_sources:changes.length,freshness_advanced:false}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
