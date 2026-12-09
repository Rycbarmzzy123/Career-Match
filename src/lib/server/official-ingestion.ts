/** Bounded official-list refresh. Visitor reads never enter this module's fetch path. */
import {licensedFeeds,blockedCooldownActive,type FeedBinding} from './licensed-policy';
import {readFeed,writeFeed,type FeedSnapshot} from './licensed-store';
import {dedupeLicensed,type LicensedJob} from './licensed-posts';
import {projectOfficial} from './official-facts';
import {parseOfficialList,type OfficialListResult} from './official-list';
import {parseExtraOfficialList} from './official-list-extra';
import {parseSuccessFactorsList} from './successfactors-list';
import {parseRetailPage,retailRequest,type RetailAdapter} from './retail-adapters';
import {retryAfterAt} from './retry-after';
import {feedRowTime} from './feed-freshness';
import {INCREMENTAL_ADAPTERS,ingestIncrementalOfficial} from './incremental-ingestion';
const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function textBody(response:Response,cap:number){const reader=response.body?.getReader();if(!reader)throw Error('Missing source body');const chunks:Uint8Array[]=[];let size=0;try{for(;;){const n=await reader.read();if(n.done)break;size+=n.value.length;if(size>cap){await reader.cancel();throw Error('Source byte cap');}chunks.push(n.value);}}finally{reader.releaseLock();}return Buffer.concat(chunks).toString('utf8');}
export async function ingestOfficialFeed(feed:FeedBinding,maxRequests:number,fetcher:typeof fetch,deadline:number):Promise<FeedSnapshot>{
 if(INCREMENTAL_ADAPTERS.includes(feed.adapter as typeof INCREMENTAL_ADAPTERS[number]))return ingestIncrementalOfficial(feed,maxRequests,fetcher,deadline);
 if(!feed.adapter||!Number.isSafeInteger(maxRequests)||maxRequests<1)throw Error('Missing official-list adapter/budget');
 const policy=licensedFeeds(),old=await readFeed(feed),now=Date.now();
 if(!policy.feeds.some(f=>f.id===feed.id&&f.policy_record_sha256===feed.policy_record_sha256))throw Error('Source assessment changed');
 if(blockedCooldownActive(old,now)||old?.status==='rate_limited'&&Date.parse(old.next_check_at)>now)return old!;
 const s:FeedSnapshot={version:1,feed_id:feed.id,policy_record_sha256:feed.policy_record_sha256,checked_at:new Date(now).toISOString(),last_success_at:old?.last_success_at??null,complete:false,status:'partial',http_status:null,next_check_at:new Date(now+feed.refresh_seconds*1000).toISOString(),requests:0,received:0,duplicates:0,invalid:0,jobs:[]};
 const rows:LicensedJob[]=[],seen=new Set<string>();let next:string|null=new URL(feed.path,feed.origin).href;
 if(feed.adapter==='rewe'){const u=new URL(next);u.search=new URLSearchParams({location:'Mannheim, Deutschland',range:'25',sort:'distance'}).toString();next=u.href;}
 if(feed.adapter==='bilfinger'){const u=new URL(next);u.search=new URLSearchParams({q:'',locationsearch:'Mannheim'}).toString();next=u.href;}
 if(feed.adapter==='bbt'){const u=new URL(next);u.searchParams.set('moreId29534281','2');next=u.href;}
 if(feed.adapter==='successfactors'||feed.adapter==='successfactors-europe'){const u=new URL(next);u.search=new URLSearchParams(feed.query).toString();next=u.href;}
 if(['dm','lidl','rossmann'].includes(feed.adapter))next=retailRequest(feed.adapter as RetailAdapter,1).url;
 const retain=(complete:boolean)=>{const ids=new Set(rows.map(j=>j.job_id)),prior=complete?[]:(old?.jobs??[]).filter(j=>!ids.has(j.job_id)&&Date.now()-feedRowTime(j)<feed.max_without_success_seconds*1000&&(!j.expires_at||Date.parse(j.expires_at)>Date.now()));const d=dedupeLicensed([...rows,...prior]);s.jobs=d.jobs;s.duplicates=d.duplicates;if(rows.length||complete)s.last_success_at=new Date().toISOString();};
 try{
  for(let page=0;next&&page<Math.min(maxRequests,feed.max_pages??1);page++){
   if(Date.now()>=deadline)break;if(licensedFeeds().key!==policy.key)throw Error('Source assessment changed');
   const url:URL=new URL(next);url.hash='';
   const allowed=feed.adapter==='rewe'?['location','range','sort','lat','lng','index']:feed.adapter==='successfactors-europe'?['q','locationsearch','sortColumn','sortDirection','startrow','searchby','d']:['aldi','bilfinger','successfactors'].includes(feed.adapter)?['q','locationsearch','sortColumn','sortDirection','startrow']:feed.adapter==='bbt'?['moreId29534281']:feed.adapter==='dm'?['q','country','perPage','page']:feed.adapter==='lidl'?['term','general']:[];
   if(url.origin!==feed.origin||url.pathname!==feed.path||[...url.searchParams.keys()].some(k=>!allowed.includes(k))||seen.has(url.href))throw Error('Unapproved/repeated list pagination');seen.add(url.href);if(page)await pause(2100);
   const response=await fetcher(url.href,{method:'GET',redirect:'manual',credentials:'omit',headers:{Accept:['dm','lidl'].includes(feed.adapter)?'application/json':'text/html','User-Agent':'CareerMatch/0.1 (minimal public job-list facts)'},signal:AbortSignal.timeout(Math.min(20000,Math.max(1,deadline-Date.now())))});s.requests++;s.http_status=response.status;
   if(response.status!==200){await response.body?.cancel();s.status=[401,403].includes(response.status)?'blocked':response.status===429?'rate_limited':'unavailable';if(s.status==='blocked')s.jobs=[];else retain(false);if(s.status==='rate_limited')s.next_check_at=retryAfterAt(response.headers.get('retry-after'),Date.now(),feed.refresh_seconds);await writeFeed(feed,s);return s;}
   const html=await textBody(response,feed.max_response_bytes);
   if(response.headers.get('cf-mitigated')==='challenge'||/<title[^>]*>\s*(?:Access denied|Just a moment|Attention Required|Captcha)/i.test(html)){s.status='blocked';s.jobs=[];await writeFeed(feed,s);return s;}
   const result:OfficialListResult=['dm','lidl','rossmann'].includes(feed.adapter)?parseRetailPage(feed.adapter as RetailAdapter,html,url.href):feed.adapter==='successfactors'||feed.adapter==='successfactors-europe'?parseSuccessFactorsList(html,url.href,{origin:feed.origin,path:feed.path,scope:feed.adapter==='successfactors-europe'?'europe':'mannheim'}):['bilfinger','awo','bbt'].includes(feed.adapter)?parseExtraOfficialList(feed.adapter as 'bilfinger'|'awo'|'bbt',html,url.href):parseOfficialList(feed.adapter as 'aldi'|'rewe'|'mvv',html,url.href);s.received+=result.facts.length;
   for(const fact of result.facts){const row=projectOfficial(feed,fact,new Date().toISOString());if(row)rows.push(row);else s.invalid++;}
   next=result.next;s.complete=result.complete&&!next;
   if(!next&&!s.complete&&!result.facts.length)throw Error('Empty list without completion evidence');
  }
  s.status=s.complete?'current':'partial';retain(s.complete);await writeFeed(feed,s);return s;
 }catch{if(s.status!=='blocked'){s.status='unavailable';retain(false);}s.diagnostic={stage:'official_list',code:'CONTROLLED_LIST_ERROR'};await writeFeed(feed,s);return s;}
}
