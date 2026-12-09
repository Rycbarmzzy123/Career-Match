import {statSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {licensedFeeds,digest,type FeedBinding} from './licensed-policy';
import {readFeed,feedFile,type FeedSnapshot} from './licensed-store';
import {dedupeLicensed} from './licensed-posts';
import {CONSUMER_FEED_VERSION,type ConsumerSummary,type ConsumerMap} from '../consumer-jobs';
import {MARKET_COUNTRIES} from '../market-geography';
import {CITY_REGISTRY,referenceIsUsable} from '../geographic-cities';
import {matchMetroPlaces,metroPlaces,metroBounds,METRO_COUNTRY,METRO_IDS,PLACES_VERSION,PLACES_ATTRIBUTION,type MetroId} from '../metro-places';
import {pilotCounts,pilotArea,physical,type PilotId,PILOTS} from '../pilot-cities';
import type {PublicJob} from '../public-jobs';
import {supportedJobMetroHits,pilotMapReferences} from '../pilot-location';
import {feedRowTime} from './feed-freshness';
import {readVectors,vectorFor} from './job-vectors';
export class LicensedQueryError extends Error{constructor(message:string,public status=400){super(message);}}
function suppressions(){try{const p=JSON.parse(readFileSync(resolve('config/public-job-suppressions.json'),'utf8'));if(!Array.isArray(p.ids)||p.ids.length>50000)throw Error();return new Set<string>(p.ids);}catch{return new Set<string>();}}
export function buildLicensedIndex(snapshots:FeedSnapshot[],feeds:FeedBinding[],key:string,now=Date.now()){
 const blocked=suppressions(),available=snapshots.filter(s=>s.status!=='blocked'&&s.last_success_at&&feeds.some(f=>f.id===s.feed_id&&s.policy_record_sha256===f.policy_record_sha256&&now-Date.parse(s.last_success_at!)<f.max_without_success_seconds*1000));
 const all=dedupeLicensed(available.flatMap(s=>s.jobs)).jobs.filter(j=>feeds.some(f=>f.id===j.source_id&&j.source===f.provider&&j.jd===''&&now-feedRowTime(j)<f.max_without_success_seconds*1000)&&!blocked.has(j.job_id)&&!blocked.has(j.employer_id)&&(!j.expires_at||Date.parse(j.expires_at)>now));
 // Count source/row aging separately from duplicate, suppression and posting-expiry exclusions.
 // A fresh copy of the same posting prevents an unavailable duplicate from counting as stale.
 const staleCandidates=snapshots.flatMap(s=>s.jobs.filter(j=>j.jd===''&&!blocked.has(j.job_id)&&!blocked.has(j.employer_id)&&(!j.expires_at||Date.parse(j.expires_at)>now)&&(!available.includes(s)||!feeds.some(f=>f.id===j.source_id&&j.source===f.provider&&now-feedRowTime(j)<f.max_without_success_seconds*1000))));
 const stale=staleCandidates.length?dedupeLicensed([...all,...staleCandidates]).jobs.length-all.length:0;
 const references=[...new Map([...CITY_REGISTRY.cities.filter(referenceIsUsable),...pilotMapReferences()].map(c=>[c.id,c])).values()];
 for(const j of all){
  const hits=j.work_mode==='remote'?[]:supportedJobMetroHits(j).filter(h=>h.place);
  if(['Mannheim','Manchester'].includes(j.city_label??'')&&!hits.some(h=>pilotMapReferences().some(p=>p.id===h.place))){j.city_label=null;j.location_kind=j.work_mode==='remote'?'remote':'unknown';}
  if(hits.length===1&&j.location_kind!=='multi'){const place=metroPlaces(hits[0].metro).find(p=>p.id===hits[0].place);if(place){j.city_label=place.name;j.location_kind='city';}}
  const candidates=j.work_mode==='remote'?[]:references.filter(c=>c.city===j.city_label&&j.countries.includes(c.country));j.mapped_city_id=candidates.length===1?candidates[0].id:null;
 }
 const jobs=all.filter(j=>j.country_status==='in_scope'),unknown=all.filter(j=>j.country_status==='unknown');
 jobs.sort((a,b)=>a.job_id.localeCompare(b.job_id,'en'));const version='public-'+digest([key,PLACES_VERSION,'shared-pilot-city-postal-v2',available.map(s=>[s.feed_id,s.checked_at,s.jobs.length]),jobs.map(j=>[j.job_id,j.city_label,j.work_mode]),[...blocked]]).slice(0,24);
 const checked=available.map(s=>s.last_success_at!).sort().at(-1)??new Date(now).toISOString();
 // A partial source check must not extend the lifetime of older retained rows.
 // Include unknown-country rows too: those remain part of the saved index.
 const dataUntil=Math.min(...available.map(s=>Date.parse(s.last_success_at!)+feeds.find(f=>f.id===s.feed_id)!.max_without_success_seconds*1000),...all.map(j=>Math.min(feedRowTime(j)+feeds.find(f=>f.id===j.source_id)!.max_without_success_seconds*1000,j.expires_at?Date.parse(j.expires_at):Infinity))),expires=Math.min(now+60000,Number.isFinite(dataUntil)?dataUntil:now+60000);
 const summary:ConsumerSummary={feed_version:CONSUMER_FEED_VERSION,snapshot_id:version,checked_at:checked,expires_at:new Date(Number.isFinite(dataUntil)?dataUntil:now+60000).toISOString(),status:stale===0&&feeds.every(f=>available.some(s=>s.feed_id===f.id&&s.complete&&s.status==='current'))?'complete':'partial',total:jobs.length,unknown:unknown.length,outside:all.length-jobs.length-unknown.length,stale,employers:new Set(jobs.map(j=>j.employer_id)).size,registered_employers:new Set(all.map(j=>j.employer_id)).size,metadata_only:jobs.length,feature_coverage:0,jd_coverage:0,registered_boards:feeds.length,access_revision:key,mode:process.env.CAREERMATCH_SERVING_MODE==='local_preview'?'local_preview':'public_noncommercial',suggestions:{locations:[...new Set(jobs.map(j=>j.location).filter((s):s is string=>!!s))].slice(0,50)},boards:feeds.map(f=>{const s=available.find(s=>s.feed_id===f.id);return{source_id:f.id,company:f.label??(f.provider==='himalayas'?'Himalayas':`Arbeitnow ${f.country??''}`),provider:f.provider,official_url:new URL(f.path,f.origin).href,status:s?'current':'unavailable',eligible_posts:jobs.filter(j=>j.source_id===f.id).length,checked_at:s?.last_success_at??null};})};
 const pilots=pilotCounts(jobs);
 const maps=new Map<string,ConsumerMap>();const map=(country:string):ConsumerMap=>{
  if(maps.has(country))return maps.get(country)!;
  const rows=country==='all'?jobs:jobs.filter(j=>j.countries.includes(country)),cities=references.flatMap(reference=>{const n=rows.filter(j=>j.work_mode!=='remote'&&j.countries.includes(reference.country)&&j.city_label===reference.city).length;return n?[{reference,count:n,jobs:[],aggregate:{snapshot_id:version,membership_hash:digest([reference.id,n])}}]:[];}),mapped=cities.reduce((n,c)=>n+c.count,0);
  const groups=new Map<string,number>();for(const j of rows)if(j.work_mode!=='remote'&&j.city_label)groups.set(j.city_label,(groups.get(j.city_label)??0)+1);
  const result={snapshot_id:version,country,eligible:rows.length,mapped,unmapped:rows.length-mapped,unknown:unknown.length,outside:summary.outside,country_counts:Object.fromEntries(MARKET_COUNTRIES.map(c=>[c.code,jobs.filter(j=>j.countries.includes(c.code)).length])),cities,city_groups:[...groups].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count),buckets:{multi:rows.filter(j=>j.location_kind==='multi').length,remote:rows.filter(j=>j.work_mode==='remote').length,unknown:rows.filter(j=>j.location_kind==='unknown').length},registry_version:CITY_REGISTRY.version,missing_location:rows.filter(j=>!j.location).length,unparsed_with_location:rows.filter(j=>j.location_kind==='unknown'&&!!j.location).length};maps.set(country,result);return result;
 };
 return{summary,jobs,pilots,version,expires,query(url:URL){
  const p=url.searchParams,allowed=new Set(['view','snapshot','offset','limit','country','q','city','bucket','unknown','metro','place','pilot','area','work_mode']);
  if(url.search.length>1200||[...p.keys()].some(k=>!allowed.has(k)||p.getAll(k).length!==1))throw new LicensedQueryError('Unsupported job query');
  const view=p.get('view')??'summary';if(!['summary','pilot','map','page','match','metro'].includes(view))throw new LicensedQueryError('Unsupported job view');
  if(view==='summary')return summary;if(view==='pilot')return{snapshot_id:version,cities:pilots,refresh_seconds:86400,physical_supply_complete:pilots.every(c=>c.city+c.nearby_30km>=100),source_coverage:summary.status};
  if(p.get('snapshot')!==version)throw new LicensedQueryError('Job snapshot changed; restart this view',409);
  const country=p.get('country')??'all';if(country!=='all'&&!MARKET_COUNTRIES.some(c=>c.code===country))throw new LicensedQueryError('Unsupported country');
  if(view==='map')return map(country);
  const metro=p.get('metro') as MetroId|null,pilot=p.get('pilot') as PilotId|null,work=p.get('work_mode')??'all';
  if(metro&&!METRO_IDS.includes(metro)||pilot&&!PILOTS.some(v=>v.id===pilot)||!['all','physical','unknown','remote'].includes(work))throw new LicensedQueryError('Invalid pilot/work mode');
  let rows=p.get('unknown')==='1'?unknown:jobs;
  if(view==='match'&&[...p.keys()].some(k=>!['view','snapshot','offset','limit'].includes(k)))throw new LicensedQueryError('Matching reads the complete pool');
  if(country!=='all')rows=rows.filter(j=>j.countries.includes(country));
  if(pilot)rows=rows.filter(j=>pilotArea(j,pilot)===(p.get('area')==='nearby'?'nearby':'city'));
  if(work==='physical')rows=rows.filter(physical);else if(work!=='all')rows=rows.filter(j=>j.work_mode===work);
  if(metro){
   rows=rows.filter(j=>j.work_mode!=='remote'&&supportedJobMetroHits(j).some(h=>h.metro===metro));
   const place=p.get('place');if(place&&place!=='all')rows=rows.filter(j=>supportedJobMetroHits(j).some(h=>h.metro===metro&&(place==='area'?h.place===null:h.place===place)));
   if(view==='metro'){const places=metroPlaces(metro).flatMap(v=>{const r=rows.filter(j=>supportedJobMetroHits(j).some(h=>h.metro===metro&&h.place===v.id));return r.length?[{id:v.id,name:v.name,lat:v.lat,lon:v.lon,count:r.length,employers:new Set(r.map(j=>j.employer_id)).size}]:[];});return{snapshot_id:version,metro,country:METRO_COUNTRY[metro],bounds:metroBounds(metro),total:rows.length,area:rows.length-places.reduce((n,p)=>n+p.count,0),places,metro_counts:Object.fromEntries(METRO_IDS.map(m=>[m,jobs.filter(j=>j.work_mode!=='remote'&&supportedJobMetroHits(j).some(h=>h.metro===m)).length])),places_version:PLACES_VERSION,attribution:PLACES_ATTRIBUTION};}
  }
  if(p.get('city')?.startsWith('city:'))rows=rows.filter(j=>j.city_label===p.get('city')!.slice(5));
  if(p.get('city')?.startsWith('mapped:')){const c=references.find(c=>c.id===p.get('city')!.slice(7));rows=rows.filter(j=>c&&j.work_mode!=='remote'&&j.city_label===c.city&&j.countries.includes(c.country));}
  const bucket=p.get('bucket');if(bucket)rows=rows.filter(j=>bucket==='remote'?j.work_mode==='remote':bucket==='unmapped'?!j.mapped_city_id:j.location_kind===bucket);
  const q=(p.get('q')??'').trim().toLowerCase();if(q.length>100)throw new LicensedQueryError('Search is too long');if(q)rows=rows.filter(j=>(j.title+' '+j.company+' '+j.location).toLowerCase().includes(q));
  const offset=Number(p.get('offset')??0),limit=Number(p.get('limit')??50);if(!/^\d{1,6}$/.test(p.get('offset')??'0')||!/^\d{1,2}$/.test(p.get('limit')??'50')||limit<1||limit>50)throw new LicensedQueryError('Page limit is 1..50');
  const vectors=view==='match'?readVectors():null;
  const page:PublicJob[]=rows.slice(offset,offset+limit).map(({provenance,freshness_basis_at,...j})=>vectors?{...j,ai_vector:vectorFor(j,vectors)}:j);while(page.length>1&&Buffer.byteLength(JSON.stringify(page))>240000)page.pop();
  return{snapshot_id:version,total:rows.length,offset,limit,jobs:page,next_offset:offset+page.length<rows.length?offset+page.length:null,pool:p.get('unknown')==='1'?'country_unknown':'verified_current_GB_EU27'};
 }};
}
let cached:{fingerprint:string;index:ReturnType<typeof buildLicensedIndex>}|undefined,pending:Promise<ReturnType<typeof buildLicensedIndex>>|undefined;
export async function licensedIndex(){
 const p=licensedFeeds(),fingerprint=p.key+'|'+p.feeds.map(f=>{try{const s=statSync(feedFile(f));return s.mtimeMs+':'+s.size;}catch{return'missing';}}).join('|')+'|'+(()=>{try{return statSync(resolve('config/public-job-suppressions.json')).mtimeMs;}catch{return 0;}})();
 if(cached?.fingerprint===fingerprint&&Date.now()<cached.index.expires)return cached.index;if(pending)return pending;
 pending=(async()=>{const snapshots=(await Promise.all(p.feeds.map(f=>readFeed(f)))).filter((v):v is FeedSnapshot=>!!v),index=buildLicensedIndex(snapshots,p.feeds,p.key);cached={fingerprint,index};return index;})().finally(()=>{pending=undefined;});return pending;
}
