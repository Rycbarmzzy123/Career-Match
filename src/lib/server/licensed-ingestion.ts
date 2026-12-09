/** Finite server ingestion only; no candidate input or visitor-triggered upstream fetch. */
import {licensedFeeds,type FeedBinding} from './licensed-policy';
import {projectLicensed,dedupeLicensed,type LicensedJob} from './licensed-posts';
import {readFeed,writeFeed,withFeedRefresh,type FeedSnapshot} from './licensed-store';
import {ingestOfficialFeed} from './official-ingestion';
import {retryAfterAt} from './retry-after';
import {feedRowTime} from './feed-freshness';
const slots=new Map<string,number>();
async function throttle(host:string){const at=Math.max(Date.now(),slots.get(host)??0);slots.set(host,at+2100);if(at>Date.now())await new Promise(r=>setTimeout(r,at-Date.now()));}
async function bounded(response:Response,cap:number){const reader=response.body?.getReader();if(!reader)throw new Error('Missing feed body');let size=0;const chunks:Uint8Array[]=[];
 try{for(;;){const n=await reader.read();if(n.done)break;size+=n.value.length;if(size>cap){await reader.cancel();throw new Error('Feed response exceeds approved byte cap');}chunks.push(n.value);}}finally{reader.releaseLock();}
 const text=Buffer.concat(chunks).toString('utf8');if(!text.trimStart().startsWith('{')&&/captcha|just a moment|access denied/i.test(text.slice(0,4096)))throw new Error('Source challenge');return JSON.parse(text);
}
export async function ingestLicensedFeed(feed:FeedBinding,maxRequests=200,fetcher:typeof fetch=fetch,deadline=Date.now()+600000){
 return withFeedRefresh(feed,()=>ingestUnlocked(feed,maxRequests,fetcher,deadline));
}
async function ingestUnlocked(feed:FeedBinding,maxRequests:number,fetcher:typeof fetch,deadline:number){
 if(feed.provider==='official_html')return ingestOfficialFeed(feed,maxRequests,fetcher,deadline);
 if(!Number.isSafeInteger(maxRequests)||maxRequests<1||maxRequests>200)throw new Error('Finite feed run budget must be 1..200');
 const policy=licensedFeeds(),previous=await readFeed(feed),start=new Date().toISOString();
 if(!policy.feeds.some(f=>f.id===feed.id))throw new Error('Feed not currently reviewed');
 const state:FeedSnapshot={version:1,feed_id:feed.id,policy_record_sha256:feed.policy_record_sha256,checked_at:start,last_success_at:previous?.last_success_at??null,complete:false,status:'partial',http_status:null,next_check_at:new Date(Date.now()+feed.refresh_seconds*1000).toISOString(),requests:0,received:0,duplicates:0,invalid:0,jobs:[]};
 const single=feed.provider==='lever'||feed.provider==='ashby',rows:LicensedJob[]=[],countries=['DE','GB'],pages=[1,1],done=new Set<number>();let next=new URL(feed.path,feed.origin),allDone=false,stage='fetch';
 const keep=(complete:boolean)=>{
  const now=Date.now(),currentIds=new Set(rows.map(j=>j.job_id)),old=complete?[]:(previous?.jobs??[]).filter(j=>!currentIds.has(j.job_id)&&now-feedRowTime(j)<feed.max_without_success_seconds*1000&&(!j.expires_at||Date.parse(j.expires_at)>now));
  const unique=dedupeLicensed([...rows,...old]);state.jobs=unique.jobs;state.duplicates=unique.duplicates;state.last_success_at=new Date().toISOString();
 };
 try{
  for(let i=0;i<maxRequests;i++){
   if(Date.now()>deadline)break;
   if(licensedFeeds().key!==policy.key)throw new Error('Source policy changed during ingestion');
   let countryIndex=0;
   if(feed.provider==='greenhouse'){next=new URL(feed.path,feed.origin);next.searchParams.set('content','false');}
   if(single){next=new URL(feed.path,feed.origin);for(const [k,v] of Object.entries(feed.query??{}))next.searchParams.set(k,v);}
   if(feed.provider==='himalayas'){
    countryIndex=i%countries.length;while(done.has(countryIndex)&&done.size<countries.length)countryIndex=(countryIndex+1)%countries.length;if(done.size===countries.length){allDone=true;break;}
    next=new URL(feed.path,feed.origin);next.searchParams.set('country',countries[countryIndex]);next.searchParams.set('page',String(pages[countryIndex]++));
   }
   if(next.origin!==feed.origin||next.pathname!==feed.path)throw new Error('Unapproved feed pagination target');
   await throttle(next.hostname);state.requests++;
   const response=await fetcher(next.href,{method:'GET',redirect:'manual',credentials:'omit',headers:{Accept:'application/json','User-Agent':'CareerMatch-PublicBeta/0.1 (licensed facts; own job-search site)'},signal:AbortSignal.timeout(20000)});state.http_status=response.status;
   if(response.status!==200){
    await response.body?.cancel();state.status=[401,403].includes(response.status)?'blocked':response.status===429?'rate_limited':'unavailable';
    if(state.status==='blocked')state.jobs=[];else{keep(false);if(!rows.length)state.last_success_at=previous?.last_success_at??null;}
    if(response.status===429)state.next_check_at=retryAfterAt(response.headers.get('retry-after'),Date.now(),feed.refresh_seconds);
    await writeFeed(feed,state);return state;
   }
   if(response.headers.get('cf-mitigated')==='challenge')throw new Error('Source challenge');
   stage='bounded_parse';state.diagnostic={stage,code:'READING',content_type:response.headers.get('content-type'),content_length:response.headers.get('content-length')};
   const body=await bounded(response,feed.max_response_bytes),items=feed.provider==='lever'?body:feed.provider==='himalayas'||feed.provider==='greenhouse'||feed.provider==='ashby'?body.jobs:body.data;stage='schema';
   if(!Array.isArray(items)||items.length>(feed.provider==='himalayas'?20:feed.provider==='greenhouse'||single?10000:1000))throw new Error('Unexpected feed schema/page size');
   if(typeof body==='string'&&/captcha|access denied/i.test(body))throw new Error('Feed challenge; stopped');
   const stamp=new Date().toISOString();state.received+=items.length;
   for(const item of items){try{const j=projectLicensed(feed.provider,item,stamp,feed.country,feed.id,feed.label);if(j)rows.push(j);else state.invalid++;}catch{state.invalid++;}}
   if(feed.provider==='himalayas'){if(!items.length)done.add(countryIndex);}
   else if(feed.provider==='greenhouse'||single){allDone=true;break;}
   else{
    const link=body.links?.next;
    if(!link){allDone=true;break;}
    const candidate=new URL(link,feed.origin);if(candidate.origin!==feed.origin||candidate.pathname!==feed.path||[...candidate.searchParams].some(([k,v])=>k!=='page'||!/^\d{1,4}$/.test(v))||candidate.href===next.href)throw new Error('Unexpected/repeated feed next link');next=candidate;
   }
   if(state.requests%10===0){keep(false);await writeFeed(feed,state);}
  }
  state.complete=allDone;state.status=allDone?'current':'partial';delete state.diagnostic;keep(allDone);await writeFeed(feed,state);return state;
 }catch(error){
  state.diagnostic={...state.diagnostic,stage,code:error instanceof SyntaxError?'INVALID_JSON':error instanceof Error&&/byte cap/.test(error.message)?'RESPONSE_OVER_APPROVED_LIMIT':error instanceof Error&&/schema/.test(error.message)?'SCHEMA_MISMATCH':'CONTROLLED_FEED_ERROR'};
  if(error instanceof Error&&error.message==='Source challenge'){state.status='blocked';state.jobs=[];}else{state.status='unavailable';keep(false);if(!rows.length)state.last_success_at=previous?.last_success_at??null;}await writeFeed(feed,state);return state;
 }
}
