/** Bounded public employer refresh. Visitor reads never call this module. */
import {licensedFeeds,digest,blockedCooldownActive,type FeedBinding} from './licensed-policy';
import {readFeed,writeFeed,type FeedSnapshot} from './licensed-store';
import {projectOfficial,type OfficialFact} from './official-facts';
import {dedupeLicensed,type LicensedJob} from './licensed-posts';
import {feedRowTime} from './feed-freshness';
import {retryAfterAt} from './retry-after';
import {parseEmployerJson,type EmployerJsonAdapter} from './employer-json';
import {structuredEmployerRequest,parseStructuredEmployerPage,type StructuredEmployerAdapter,type StructuredEmployerRequest} from './structured-employers';
import {institutionRequest,parseInstitutionList,ziDetailRequest,parseZiDetail,type InstitutionAdapter,type InstitutionDetailRef} from './institution-lists';
export const INCREMENTAL_ADAPTERS=['suedzucker','phoenix','osapiens','daimler-truck','th-mannheim-bite','dhbw-mannheim-bite','zi','rnv','roche'] as const;
type RequestPlan={url:string;method:'GET'|'POST';body?:string;structured?:StructuredEmployerRequest;detail?:InstitutionDetailRef};
export type IncrementalIngestOptions={now?:()=>number;sleep?:(ms:number)=>Promise<void>};
async function body(response:Response,cap:number){const reader=response.body?.getReader();if(!reader)throw Error('Missing source body');let bytes=0;const chunks:Uint8Array[]=[];try{for(;;){const r=await reader.read();if(r.done)break;bytes+=r.value.length;if(bytes>cap){await reader.cancel();throw Error('Source byte cap');}chunks.push(r.value);}}finally{reader.releaseLock();}return Buffer.concat(chunks).toString('utf8');}
export async function ingestIncrementalOfficial(feed:FeedBinding,maxRequests:number,fetcher:typeof fetch,deadline:number,options:IncrementalIngestOptions={}):Promise<FeedSnapshot>{
 const adapter=feed.adapter!,clock=options.now??Date.now,sleep=options.sleep??(ms=>new Promise(r=>setTimeout(r,ms))),policy=licensedFeeds(),old=await readFeed(feed),start=clock();
 if(!INCREMENTAL_ADAPTERS.includes(adapter as typeof INCREMENTAL_ADAPTERS[number])||!Number.isSafeInteger(maxRequests)||maxRequests<1)throw Error('Unsupported incremental source/budget');
 if(!policy.feeds.some(f=>f.id===feed.id&&f.policy_record_sha256===feed.policy_record_sha256))throw Error('Source assessment changed');
 if(blockedCooldownActive(old,start)||old?.status==='rate_limited'&&Date.parse(old.next_check_at)>start)return old!;
 const state:FeedSnapshot={version:1,feed_id:feed.id,policy_record_sha256:feed.policy_record_sha256,checked_at:new Date(start).toISOString(),last_success_at:old?.last_success_at??null,complete:false,status:'partial',http_status:null,next_check_at:new Date(start+feed.refresh_seconds*1000).toISOString(),requests:0,received:0,duplicates:0,invalid:0,jobs:[],...(old?.last_request_at?{last_request_at:old.last_request_at}:{})};
 const rows:LicensedJob[]=[],seen=new Set<string>(),queue:RequestPlan[]=[],multi:NonNullable<FeedSnapshot['location_exclusions']>=[];let fullyRead=false,detailListingComplete=false,detailFailures=false;
 const structured=['daimler-truck','th-mannheim-bite','dhbw-mannheim-bite'].includes(adapter);
 if(structured){const request=structuredEmployerRequest(adapter as StructuredEmployerAdapter);queue.push({...request,structured:request});}
 else if(['zi','rnv','roche'].includes(adapter))queue.push(institutionRequest(adapter as InstitutionAdapter));
 else{const u=new URL(feed.path,feed.origin);u.search=new URLSearchParams(feed.query).toString();queue.push({url:u.href,method:'GET'});}
 function add(facts:OfficialFact[],other:OfficialFact[]=[]){state.received+=facts.length;for(const fact of facts){const row=projectOfficial(feed,fact,new Date(clock()).toISOString());if(row)rows.push(row);else state.invalid++;}for(const fact of other){if(!fact.sourceId||!fact.title||/[\w.+-]+@[\w.-]+/.test(fact.title+' '+fact.location)||fact.expiresAt&&Date.parse(fact.expiresAt)<=clock())continue;multi.push({checked_at:new Date(clock()).toISOString(),kind:'multi',source_id:feed.id,post_id:fact.sourceId,title:fact.title,source_url:fact.sourceUrl,location:fact.location,expires_at:fact.expiresAt??null});}}
 function retain(complete:boolean){const ids=new Set(rows.map(j=>j.job_id)),prior=complete?[]:(old?.jobs??[]).filter(j=>!ids.has(j.job_id)&&clock()-feedRowTime(j)<feed.max_without_success_seconds*1000&&(!j.expires_at||Date.parse(j.expires_at)>clock()));const d=dedupeLicensed([...rows,...prior]);state.jobs=d.jobs;state.duplicates=d.duplicates;const multiIds=new Set(multi.map(j=>j.post_id));state.location_exclusions=[...multi,...(complete?[]:(old?.location_exclusions??[]).filter(j=>!multiIds.has(j.post_id)&&clock()-Date.parse(j.checked_at)<feed.max_without_success_seconds*1000&&(!j.expires_at||Date.parse(j.expires_at)>clock())))];if(rows.length||complete)state.last_success_at=new Date(clock()).toISOString();}
 try{
  while(queue.length&&state.requests<Math.min(maxRequests,feed.max_pages??1)){
   if(clock()>=deadline)break;if(licensedFeeds().key!==policy.key)throw Error('Source assessment changed');
   const request=queue.shift()!,url=new URL(request.url);if(url.origin!==feed.origin||url.username||url.password||url.port)throw Error('Source request host mismatch');
   if(request.detail)ziDetailRequest(request.detail);else if(url.pathname!==feed.path)throw Error('Source request path mismatch');
   const key=digest([request.method,url.href,request.body??'']);if(seen.has(key))throw Error('Repeated source page');seen.add(key);
   // Persist before sending, so process termination cannot erase a source's crawl delay.
   const peers=await Promise.all(policy.feeds.filter(f=>f.origin===feed.origin).map(f=>readFeed(f))),last=Math.max(0,...peers.map(s=>Date.parse(s?.last_request_at??'')||0),Date.parse(state.last_request_at??'')||0),delay=(feed.robots_delay_seconds??2.1)*1000,wait=last+delay-clock();
   if(wait>0){if(clock()+wait>=deadline)break;await sleep(wait);}
   state.last_request_at=new Date(clock()).toISOString();await writeFeed(feed,{...state,jobs:old?.jobs??[],location_exclusions:old?.location_exclusions});
   const response=await fetcher(url.href,{method:request.method,body:request.body,redirect:'manual',credentials:'omit',headers:{Accept:['zi','rnv','roche'].includes(adapter)?'text/html':'application/json','User-Agent':'CareerMatch/0.1 (minimal public job-list facts)',...(request.method==='POST'?{'Content-Type':'application/json'}:{})},signal:AbortSignal.timeout(Math.min(20000,Math.max(1,deadline-clock())))});state.requests++;state.http_status=response.status;
   if(response.status!==200){await response.body?.cancel();if(request.detail&&[404,410].includes(response.status))continue;state.status=[401,403].includes(response.status)?'blocked':response.status===429?'rate_limited':'unavailable';if(state.status==='blocked'){state.jobs=[];state.location_exclusions=[];}else retain(false);if(state.status==='rate_limited')state.next_check_at=retryAfterAt(response.headers.get('retry-after'),clock(),feed.refresh_seconds);await writeFeed(feed,state);return state;}
   const text=await body(response,feed.max_response_bytes);if(response.headers.get('cf-mitigated')==='challenge'||/<title[^>]*>\s*(?:Access denied|Just a moment|Attention Required|Captcha)/i.test(text)){state.status='blocked';state.jobs=[];state.location_exclusions=[];await writeFeed(feed,state);return state;}
   if(structured){const parsed=parseStructuredEmployerPage(adapter as StructuredEmployerAdapter,text,request.structured!);add(parsed.facts,parsed.multiLocationFacts);if(parsed.nextOffset!==null){const next=structuredEmployerRequest(adapter as StructuredEmployerAdapter,parsed.nextOffset);queue.push({...next,structured:next});}fullyRead=parsed.complete;if(parsed.diagnostic)state.diagnostic={stage:'source_counts',code:parsed.diagnostic.code};}
   else if(['zi','rnv','roche'].includes(adapter)){
    const parsed=request.detail?parseZiDetail(text,request.detail):parseInstitutionList(adapter as InstitutionAdapter,text,url.href);add(parsed.facts,parsed.multiLocationFacts);
    if(adapter==='zi'&&!request.detail){detailListingComplete=parsed.listingComplete===true;if(parsed.detailRefs.length>40)throw Error('ZI detail budget exceeded');queue.push(...parsed.detailRefs.map(ref=>({...ziDetailRequest(ref),detail:ref})));fullyRead=detailListingComplete;}
    else if(adapter==='zi'){if(!parsed.complete&&parsed.excluded===0)detailFailures=true;fullyRead=detailListingComplete&&!detailFailures;}
    else{fullyRead=parsed.complete;if(parsed.next)queue.push(institutionRequest(adapter as InstitutionAdapter,parsed.next));}
   }else{const parsed=parseEmployerJson(adapter as EmployerJsonAdapter,text,url.href,clock());add(parsed.facts,parsed.multiCityFacts);state.invalid+=parsed.excludedNonCity+parsed.excludedRemote+parsed.expired+parsed.excludedPools.length+parsed.excludedByRobots.length;fullyRead=parsed.complete;}
  }
  state.complete=fullyRead&&queue.length===0;state.status=state.complete?'current':'partial';retain(state.complete);await writeFeed(feed,state);return state;
 }catch{state.status='unavailable';retain(false);state.diagnostic={stage:'incremental_list',code:'CONTROLLED_SOURCE_ERROR'};await writeFeed(feed,state);return state;}
}
