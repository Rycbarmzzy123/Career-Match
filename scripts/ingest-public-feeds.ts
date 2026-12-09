import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {licensedFeeds} from '../src/lib/server/licensed-policy';
import {ingestLicensedFeed} from '../src/lib/server/licensed-ingestion';
import {pilotCounts} from '../src/lib/pilot-cities';
import {dedupeLicensed} from '../src/lib/server/licensed-posts';
import {readFeed} from '../src/lib/server/licensed-store';
async function main(){
 const providerArg=process.argv.find(a=>a.startsWith('--provider='))?.split('=')[1],feedArg=process.argv.find(a=>a.startsWith('--feed='))?.slice(7),max=Number(process.argv.find(a=>a.startsWith('--max='))?.split('=')[1]??200),policy=licensedFeeds();
 const feeds=policy.feeds.filter(f=>(!providerArg||f.provider===providerArg)&&(!feedArg||f.id===feedArg));if(!feeds.length)throw new Error('No bound public feeds for requested run');
 const results=[];for(const feed of feeds){const prior=await readFeed(feed),cooling=prior&&(prior.status==='blocked'||prior.status==='rate_limited'&&Date.parse(prior.next_check_at)>Date.now()),scheduled=process.argv.includes('--respect-schedule')&&prior&&Date.parse(prior.next_check_at)>Date.now();const state=cooling||scheduled?prior!:await ingestLicensedFeed(feed,max);results.push(state);console.log(JSON.stringify({source:feed.id,status:state.status,http_status:state.http_status,requests:state.requests,received:state.received,normalized:state.jobs.length,invalid:state.invalid,complete:state.complete,diagnostic:state.diagnostic,pilots:pilotCounts(state.jobs),skipped_due_to_cooldown_or_schedule:!!(cooling||scheduled)}));}
 const all=dedupeLicensed(results.flatMap(r=>r.jobs)),eligible=all.jobs.filter(j=>j.country_status==='in_scope');
 const report={at:new Date().toISOString(),run:'finite public licensed source acquisition',sources:results.map(r=>({id:r.feed_id,status:r.status,http_status:r.http_status,requests:r.requests,received:r.received,normalized:r.jobs.length,complete:r.complete})),unique:all.jobs.length,eligible_UK_EU:eligible.length,cross_source_duplicates:all.duplicates,pilots:pilotCounts(eligible),raw_bodies_or_rows_in_evidence:false};
 const dir=resolve(process.argv.find(a=>a.startsWith('--evidence-dir='))?.slice(15)??'../evidence/engineering/PUBLIC-RELEASE_2026-10-31');await mkdir(dir,{recursive:true});await writeFile(resolve(dir,feedArg?'DE_DIAGNOSTIC.json':providerArg==='arbeitnow'?'ARBEITNOW_SUPPLY.json':'PUBLIC_SUPPLY.json'),JSON.stringify(report,null,2)+'\n');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
