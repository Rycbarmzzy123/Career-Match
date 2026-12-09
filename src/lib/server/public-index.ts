import {createHash} from "node:crypto";
import {statSync} from "node:fs";
import {join} from "node:path";
import {CITY_REGISTRY,referenceIsUsable} from "../geographic-cities";
import {MARKET_COUNTRIES} from "../market-geography";
import {PUBLIC_FEED_VERSION,PUBLIC_FRESHNESS_SECONDS,type PublicJob,type PublicMap,type PublicMetro,type PublicPage,type PublicSnapshot,type PublicSummary,type SourceRegistration} from "../public-jobs";
import {publicStorePath,readRegistry,readSuppressions,registryPaths,suppressionPath} from "./public-registry";
import {allowedJobHost} from "./ats-adapters";
import {readPublicSnapshot} from "./public-store";
import {mergedLocalSnapshot,oneOffPath} from "./oneoff-job-store";
import {emptyPublicStatus} from "./public-source-status";
import {servingAccess,type ServingAccess} from "./source-rights";
import {matchMetroPlaces,metroBounds,metroPlaces,METRO_COUNTRY,METRO_IDS,PLACES_ATTRIBUTION,PLACES_VERSION,type MetroId} from "../metro-places";

export class PublicQueryError extends Error{constructor(message:string,public status:number){super(message);}}
export type Query={view:"summary"|"map"|"page"|"match"|"metro";snapshot?:string;country:string;city?:string;bucket?:string;q:string;offset:number;limit:number;unknown:boolean;metro?:MetroId;place?:string};
const countries=new Set(MARKET_COUNTRIES.map(c=>c.code));
export function parsePublicQuery(url:URL):Query{
  const p=url.searchParams,allowed=new Set(["view","snapshot","country","city","bucket","q","offset","limit","unknown","metro","place"]);
  // Metro views: view=metro&metro=<id>, or view=page&metro=<id>[&place=<geonameid>|area|all][&q=...]. No mixing with country/city/bucket filters.
  const metro=p.get("metro")??undefined,place=p.get("place")??undefined;
  if(metro!==undefined||place!==undefined||p.get("view")==="metro"){
    if([...p.keys()].some(k=>!allowed.has(k)||p.getAll(k).length!==1))throw new PublicQueryError("Unsupported or duplicate public-job query field; never send CV/profile",400);
    const view=p.get("view")??"",offset=p.get("offset")??"0",limit=p.get("limit")??"50",q=(p.get("q")??"").trim(),snapshot=p.get("snapshot")??undefined;
    if(!["metro","page"].includes(view)||!metro||!(METRO_IDS as string[]).includes(metro)||place!==undefined&&(view!=="page"||!/^(\d{1,12}|area|all)$/.test(place))||["country","city","bucket","unknown"].some(k=>p.has(k))||!/^\d{1,6}$/.test(offset)||!/^\d{1,2}$/.test(limit)||Number(limit)<1||Number(limit)>50||q.length>100||!snapshot||!/^public-[a-f0-9]{24}$/.test(snapshot))throw new PublicQueryError("Invalid bounded metro query",400);
    return{view:view as "metro"|"page",country:"all",snapshot,q,offset:Number(offset),limit:Number(limit),unknown:false,metro:metro as MetroId,place:place??"all"};
  }
  if(url.search.length>1200||[...p.keys()].some(k=>!allowed.has(k)||p.getAll(k).length!==1))throw new PublicQueryError("Unsupported or duplicate public-job query field; never send CV/profile",400);
  const view=p.get("view")??"summary",country=p.get("country")??"all",offset=p.get("offset")??"0",limit=p.get("limit")??(view==="match"?"200":"50"),q=(p.get("q")??"").trim(),city=p.get("city")??undefined,bucket=p.get("bucket")??undefined,snapshot=p.get("snapshot")??undefined;
  if(!["summary","map","page","match"].includes(view)||country!=="all"&&!countries.has(country)||!/^\d{1,6}$/.test(offset)||!/^\d{1,3}$/.test(limit)||Number(offset)>150000||Number(limit)<1||Number(limit)>(view==="match"?200:50)||q.length>100||city&&(!/^(mapped:\d{1,15}|city:.{1,100})$/.test(city))||bucket&&!["multi","remote","unknown","unmapped"].includes(bucket)||city&&bucket||snapshot&&!/^public-[a-f0-9]{24}$/.test(snapshot)||p.has("unknown")&&p.get("unknown")!=="1")throw new PublicQueryError("Invalid bounded public-job query",400);
  if(view==="match"&&(country!=="all"||q||city||bucket||p.has("unknown")))throw new PublicQueryError("Matching always reads the complete declared GB/EU27 snapshot",400);
  if(view!=="summary"&&!snapshot)throw new PublicQueryError("A snapshot version is required",400);
  return{view:view as Query["view"],country,snapshot,city,bucket,q,offset:Number(offset),limit:Number(limit),unknown:p.has("unknown")};
}
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0,24);
export function preparePublicIndex(snapshot:PublicSnapshot,registry:SourceRegistration[],suppressed=new Set<string>(),now=Date.now(),authorization?:{key:string;until:number}){
  const approved=new Map(registry.filter(s=>s.enabled&&s.use_status==="private_metadata_allowed"&&!suppressed.has(s.source_id)&&!suppressed.has(s.employer_id)).map(s=>[s.source_id,s]));
  const statuses=new Map(snapshot.sources.map(s=>[s.source_id,s]));
  if(!snapshot.sources.some(s=>approved.has(s.source_id)&&s.status==="current"&&s.complete&&s.validated_at&&Date.parse(s.validated_at)+PUBLIC_FRESHNESS_SECONDS*1000>now))throw new SourceRefreshRequiredError();
  const persistedSuppressed=new Set(snapshot.suppressed_ids),seen=new Set<string>(),current:PublicJob[]=[];let stale=0,expires=Infinity;
  for(const job of snapshot.jobs){
    const source=approved.get(job.source_id),status=statuses.get(job.source_id),stamp=Date.parse(job.validated_at),end=stamp+PUBLIC_FRESHNESS_SECONDS*1000;
    if(!source||suppressed.has(job.job_id)||persistedSuppressed.has(job.job_id)||seen.has(job.job_id))continue;
    seen.add(job.job_id);
    if(!status||status.status!=="current"||!status.complete||job.availability!=="current"||!Number.isFinite(stamp)||end<=now){stale++;continue;}
    // Re-project the internal schema: forbidden fields in a corrupted/old snapshot cannot leak.
    if(job.jd!==""||job.feature_status!=="metadata_only"||!job.job_id.startsWith(source.source_id+":"))throw new PublicQueryError("Snapshot field-policy violation",503);
    const official=new URL(job.source_url);if(official.protocol!=="https:"||official.username||official.password||official.port||!allowedJobHost(source,official.hostname))throw new PublicQueryError("Snapshot navigation policy violation",503);
    current.push({job_id:job.job_id,source_id:job.source_id,employer_id:source.employer_id,source:source.ats,source_url:job.source_url,board_token:source.slug,post_id:job.post_id,company:source.ats==='official_html'?(job.actual_hiring_entity||source.employer_name):source.employer_name,title:job.title,location:job.location,fetched_at:job.fetched_at,validated_at:job.validated_at,updated_at:job.updated_at,departments:[],jd:"",availability:"current",countries:job.countries,country_status:job.country_status,mapped_city_id:job.mapped_city_id,city_label:job.city_label,location_kind:job.location_kind,feature_status:"metadata_only",...(source.ats==='official_html'?{actual_hiring_entity:job.actual_hiring_entity??null,issuer_name:source.employer_name}:{})});expires=Math.min(expires,end);
  }
  current.sort((a,b)=>a.job_id.localeCompare(b.job_id,"en"));
  const eligible=current.filter(j=>j.country_status==="in_scope"),unknown=current.filter(j=>j.country_status==="unknown"),outside=current.length-eligible.length-unknown.length;
  const version=`public-${hash([authorization?.key??"internal-only",snapshot.snapshot_id,[...approved.values()], [...suppressed].sort(),eligible.map(j=>j.job_id),unknown.map(j=>j.job_id)])}`;
  const byCountry=new Map<string,PublicJob[]>([["all",eligible]]);
  for(const c of countries)byCountry.set(c,eligible.filter(j=>j.countries.includes(c)));
  const facets=Object.fromEntries([...countries].map(c=>[c,byCountry.get(c)!.length]));
  const effectiveBoards=[...approved.values()].map(source=>{
    const s=statuses.get(source.source_id)??emptyPublicStatus(source);
    const fresh=s.complete&&s.status==="current"&&!!s.validated_at&&Date.parse(s.validated_at)+PUBLIC_FRESHNESS_SECONDS*1000>now;
    if(fresh)expires=Math.min(expires,Date.parse(s.validated_at!)+PUBLIC_FRESHNESS_SECONDS*1000);
    const rows=current.filter(j=>j.source_id===s.source_id);
    return fresh?{...s,current:rows.length,nonprospect:rows.length,in_scope:rows.filter(j=>j.country_status==="in_scope").length,unknown_country:rows.filter(j=>j.country_status==="unknown").length,outside:rows.filter(j=>j.country_status==="out_of_scope").length}: {...s,status:s.status==="current"?"unavailable" as const:s.status,current:0,stale:s.stale+s.current,in_scope:0,unknown_country:0,outside:0,error:s.status==="current"?"Source validation expired; excluded from current queries":s.error};
  });
  const maps=new Map<string,PublicMap>();
  for(const [country,rows] of byCountry){
    const cities=CITY_REGISTRY.cities.filter(referenceIsUsable).flatMap(reference=>{
      const jobs=rows.filter(j=>j.mapped_city_id===reference.id);return jobs.length?[{reference,count:jobs.length,jobs:[],aggregate:{snapshot_id:version,membership_hash:hash(jobs.map(j=>j.job_id))}}]:[];
    });
    const cityGroups=new Map<string,number>();for(const j of rows)if(j.location_kind==="city"&&j.city_label)cityGroups.set(j.city_label,(cityGroups.get(j.city_label)??0)+1);
    const mapped=cities.reduce((n,c)=>n+c.count,0);
    maps.set(country,{snapshot_id:version,country,eligible:rows.length,mapped,unmapped:rows.length-mapped,unknown:unknown.length,outside,country_counts:facets,cities,city_groups:[...cityGroups].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)),buckets:{multi:rows.filter(j=>j.location_kind==="multi").length,remote:rows.filter(j=>j.location_kind==="remote").length,unknown:rows.filter(j=>j.location_kind==="unknown").length},registry_version:CITY_REGISTRY.version,missing_location:rows.filter(j=>!j.location?.trim()).length,unparsed_with_location:rows.filter(j=>j.location_kind==="unknown"&&!!j.location?.trim()).length});
  }
  // Invited-test metros: each eligible post is assigned to at most one place (or the region-wide bucket) per metro.
  const metroRows=new Map<MetroId,{all:PublicJob[];byPlace:Map<string,PublicJob[]>;area:PublicJob[]}>(METRO_IDS.map(id=>[id,{all:[],byPlace:new Map(),area:[]}]));
  for(const job of eligible)for(const hit of matchMetroPlaces(job.location,job.countries)){
    const m=metroRows.get(hit.metro)!;m.all.push(job);
    if(hit.place)(m.byPlace.get(hit.place)??m.byPlace.set(hit.place,[]).get(hit.place)!).push(job);else m.area.push(job);
  }
  const metroCounts=Object.fromEntries(METRO_IDS.map(id=>[id,metroRows.get(id)!.all.length]));
  const metroViews=new Map<MetroId,PublicMetro>(METRO_IDS.map(id=>{
    const m=metroRows.get(id)!,lookup=new Map(metroPlaces(id).map(p=>[p.id,p]));
    const places=[...m.byPlace].map(([pid,jobs])=>{const p=lookup.get(pid)!;return{id:pid,name:p.name,lat:p.lat,lon:p.lon,count:jobs.length,employers:new Set(jobs.map(j=>j.employer_id)).size};}).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"en"));
    return[id,{snapshot_id:version,metro:id,country:METRO_COUNTRY[id],bounds:metroBounds(id),total:m.all.length,area:m.area.length,places,metro_counts:metroCounts,places_version:PLACES_VERSION,attribution:PLACES_ATTRIBUTION}];
  }));
  if(authorization)expires=Math.min(expires,authorization.until);
  const summary:PublicSummary={feed_version:PUBLIC_FEED_VERSION,snapshot_id:version,checked_at:snapshot.checked_at,expires_at:new Date(Number.isFinite(expires)?expires:Date.parse(snapshot.checked_at)+PUBLIC_FRESHNESS_SECONDS*1000).toISOString(),status:stale||effectiveBoards.some(s=>s.status!=="current")?"partial":"complete",total:eligible.length,unknown:unknown.length,outside,stale,employers:new Set(eligible.map(j=>j.employer_id)).size,registered_employers:new Set(registry.filter(s=>s.enabled&&s.use_status==="private_metadata_allowed").map(s=>s.employer_id)).size,metadata_only:eligible.length,feature_coverage:0,jd_coverage:0,boards:effectiveBoards.map(s=>({...s,changes:{...s.changes,removed:s.changes.removed.slice(0,20)},excluded:s.excluded.slice(0,10),warnings:s.warnings.slice(0,10)})),cache_policy:"Private metadata index. Background target 15min, not real-time. Source failures/expiry excluded. User reload never crawls ATS.",coverage_notice:"Connected verified sources only; GB/EU27 explicit country evidence; unknown countries separate. Metadata title/location ranking only; all qualification requirements unknown. No full JD or derived-JD features retained. Private engineering use; public release pending.",worker_last_tick:null,suggestions:{locations:[...new Set(eligible.map(j=>j.location).filter((v):v is string=>!!v))].sort().slice(0,50)}};
  return {version,expires_at:Date.parse(summary.expires_at),summary,query(query:Query){
    if(query.snapshot&&query.snapshot!==version)throw new PublicQueryError("Snapshot changed. Reload sources and restart this view/comparison",409);
    if(query.view==="summary")return summary;
    if(query.view==="map")return maps.get(query.country)!;
    if(query.view==="metro")return metroViews.get(query.metro!)!;
    let rows=query.unknown?unknown:byCountry.get(query.country)!;
    if(query.metro){const m=metroRows.get(query.metro)!;rows=query.place==="all"?m.all:query.place==="area"?m.area:m.byPlace.get(query.place!)??[];}
    if(query.city?.startsWith("mapped:"))rows=rows.filter(j=>j.mapped_city_id===query.city!.slice(7));
    if(query.city?.startsWith("city:"))rows=rows.filter(j=>j.city_label===query.city!.slice(5));
    if(query.bucket)rows=rows.filter(j=>query.bucket==="unmapped"?!j.mapped_city_id:j.location_kind===query.bucket);
    if(query.q)rows=rows.filter(j=>(j.title+" "+j.company+" "+j.location).toLowerCase().includes(query.q.toLowerCase()));
    const jobs=rows.slice(query.offset,query.offset+query.limit);
    while(jobs.length>1&&Buffer.byteLength(JSON.stringify(jobs))>240000)jobs.pop();
    return{snapshot_id:version,total:rows.length,offset:query.offset,limit:query.limit,jobs,next_offset:query.offset+jobs.length<rows.length?query.offset+jobs.length:null,pool:query.unknown?"country_unknown":"verified_current_GB_EU27"} satisfies PublicPage;
  }};
}
type Index=ReturnType<typeof preparePublicIndex>;
/** Disk reload is singleflight and local-only; request handlers await readiness. */
export class SourceAccessError extends PublicQueryError{constructor(){super("Job data is not available for this deployment mode or reviewed source scope. This is not a zero-job result.",403);}}
export class SourceRefreshRequiredError extends PublicQueryError{constructor(){super("No fresh complete source validation. The saved job list needs a source update; your CV and profile are unchanged. This is not a zero-job result.",503);}}
export function createPublicIndexReader(directory=publicStorePath(),accessProvider:(registry:SourceRegistration[])=>ServingAccess=servingAccess){
  let index:Index|null=null,pending:Promise<void>|null=null,revision="",failure:PublicQueryError|null=null;
  let inputs:{snapshot:PublicSnapshot;suppressed:Set<string>;accessKey:string}|null=null;
  const access=()=>{const a=accessProvider(readRegistry());if(!a.purpose||!a.allowed.length)throw new SourceAccessError();return a;};
  const suppressed=(a:ServingAccess)=>new Set([...readSuppressions(),...(a.bundle.manifest?.deny.posts??[])]);
  function build(snapshot:PublicSnapshot,a:ServingAccess){return preparePublicIndex(snapshot,a.allowed,suppressed(a),Date.now(),{key:a.key,until:a.until});}
  function fingerprint(a:ServingAccess){return[...registryPaths(),suppressionPath(),oneOffPath(directory)].map(path=>{try{const s=statSync(path);return`${s.mtimeMs}:${s.size}`;}catch{return"missing";}}).concat(a.key,(()=>{try{const s=statSync(join(directory,"current.json"));return`${s.mtimeMs}:${s.size}`;}catch{return"missing";}})()).join("|");}
  function reload(){if(pending)return pending;pending=(async()=>{try{const snapshot=await mergedLocalSnapshot(await readPublicSnapshot(directory),directory);if(!snapshot)throw new SourceRefreshRequiredError();const a=access();index=build(snapshot,a);inputs={snapshot,suppressed:suppressed(a),accessKey:a.key};revision=fingerprint(a);failure=null;}catch(error){index=null;inputs=null;failure=error instanceof PublicQueryError?error:new PublicQueryError("Saved job data could not be read",503);}finally{pending=null;}})();return pending;}
  async function ready(){const a=access();if(!index||fingerprint(a)!==revision||Date.now()>=index.expires_at)await reload();}
  return{reload,ready,access,query(query:Query){
    const a=access(),current=fingerprint(a),controls=(value:string)=>value.split("|").slice(0,-1).join("|");
    if(current!==revision){if(controls(current)!==controls(revision)){index=null;inputs=null;}void reload();}
    if(index&&Date.now()>=index.expires_at){try{if(!inputs||inputs.accessKey!==a.key)throw new SourceAccessError();index=build(inputs.snapshot,a);}catch{index=null;void reload();}}
    if(!index){void reload();throw failure??new PublicQueryError("Job data is loading; please try again shortly",503);}
    return index.query(query);
  }};
}
let reader:ReturnType<typeof createPublicIndexReader>|undefined;
export const publicIndex=()=>reader??(reader=createPublicIndexReader());
