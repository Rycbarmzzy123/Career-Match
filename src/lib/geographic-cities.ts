import registryData from "../data/city-reference-v1.json";
import type { CityJob, aggregateCityDensity } from "./city-density";

export type CityReference = {
  id: string; city: string; country: string; admin1: string; admin2: string;
  gazetteer_name: string; latitude: number; longitude: number; status: string; source_url: string;
  evidence: {location:string;board:string;job_id:string;url:string}[];
};
export type MapCityReference=Pick<CityReference,"id"|"city"|"country"|"latitude"|"longitude"|"source_url">;
export type GeographicCity = {reference:MapCityReference;count:number;jobs:CityJob[];aggregate?:{snapshot_id:string;membership_hash:string}};
export const CITY_REGISTRY = registryData;
export const MAP_WIDTH=1000, MAP_HEIGHT=500;
export const MAP_PRESETS = {
  world:{x:0,y:0,width:1000,height:500},
  europe:{x:440,y:55,width:200,height:100},
} as const;
export type MapPreset = keyof typeof MAP_PRESETS;
const countryMarkers:Record<string,readonly string[]>={NL:["netherlands"],IN:["india"],DE:["germany"],US:["us","united states"],DK:["denmark"],IT:["italy"],FI:["finland"],GB:["united kingdom"],ES:["spain"],FR:["france"],BR:["brazil"],SG:["singapore"],SE:["sweden"],JP:["japan"],CH:["switzerland"]};
const usStates:Record<string,string>={IL:"illinois",NY:"new york",NC:"north carolina",CA:"california"};
const normalise=(value:string)=>value.normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("en");
const stripHybrid=(value:string)=>value.replace(/(?:,?\s*\(hybrid\)|,\s*hybrid)$/i,"");

/** Equirectangular reference projection, shared with the pinned SVG preparation. */
export function projectReference(latitude:unknown,longitude:unknown):{x:number;y:number}|null {
  if(typeof latitude!=="number"||typeof longitude!=="number"||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
  return{x:(longitude+180)*MAP_WIDTH/360,y:(90-latitude)*MAP_HEIGHT/180};
}
/** Visible circle area is proportional to count; no minimum radius or cap distorts it. */
export function bubbleRadius(count:number,scale=1):number {
  return Number.isFinite(count)&&count>0&&Number.isFinite(scale)&&scale>0?2.5*Math.sqrt(count)*scale:0;
}
export function isMapActivationKey(key:string){return key==="Enter"||key===" ";}
export function isLocalMapAsset(url:unknown):url is string {return typeof url==="string"&&url.startsWith("/_next/static/media/")&&!/[\\\r\n]/.test(url);}

function supportsCountry(label:string,reference:CityReference) {
  const tokens=label.split(",").map(normalise),markers=countryMarkers[reference.country]??[];
  if(!markers.some(marker=>tokens.includes(marker)))return false;
  return reference.country!=="US"||!!usStates[reference.admin1]&&tokens.includes(usStates[reference.admin1]);
}
export function referenceIsUsable(reference:CityReference):boolean {
  return reference.status==="supported"&&/^\d+$/.test(reference.id)&&!!reference.city&&!!countryMarkers[reference.country]
    &&projectReference(reference.latitude,reference.longitude)!==null&&reference.source_url===`https://www.geonames.org/${reference.id}/`
    &&Array.isArray(reference.evidence)&&reference.evidence.length>0&&reference.evidence.every(evidence=>
      evidence!==null&&typeof evidence.location==="string"&&supportsCountry(normalise(evidence.location),reference)&&typeof evidence.board==="string"&&!!evidence.board&&typeof evidence.job_id==="string"&&evidence.job_id.startsWith(evidence.board+":")&&typeof evidence.url==="string"&&evidence.url.startsWith("https://"));
}

/** Only consumes the already validated, deduplicated city partition; never remote/multi/unknown. */
export function geographicCoverage(density:ReturnType<typeof aggregateCityDensity>,references:readonly CityReference[]=registryData.cities) {
  const idCounts=new Map<string,number>();
  for(const reference of references)idCounts.set(reference.id,(idCounts.get(reference.id)??0)+1);
  const usable=references.filter(reference=>referenceIsUsable(reference)&&idCounts.get(reference.id)===1);
  const rules=new Map<string,CityReference[]>();
  for(const reference of usable)for(const evidence of reference.evidence){
    const key=reference.city+"\0"+normalise(evidence.location);
    const existing=rules.get(key)??[];
    if(!existing.some(item=>item.id===reference.id))rules.set(key,[...existing,reference]);
  }
  const mapped=new Map<string,GeographicCity>(),unmappedJobs:CityJob[]=[],seen=new Set<string>();
  for(const group of density.cities)for(const job of group.jobs){
    if(seen.has(job.job_id))continue;seen.add(job.job_id);
    const parts=(job.location??"").split(/;|\|/).map(part=>normalise(stripHybrid(part))).filter(Boolean);
    const matches=parts.map(part=>rules.get(group.name+"\0"+part)??[]);
    const selected=matches.length&&matches.every(list=>list.length===1&&list[0].id===matches[0][0]?.id)?matches[0][0]:null;
    if(!selected){unmappedJobs.push(job);continue;}
    const point=mapped.get(selected.id)??{reference:selected,count:0,jobs:[]};
    point.jobs.push(job);point.count++;mapped.set(selected.id,point);
  }
  const cities=[...mapped.values()].sort((a,b)=>b.count-a.count||a.reference.city.localeCompare(b.reference.city,"en"));
  const mappedCount=cities.reduce((sum,city)=>sum+city.count,0);
  return{cities,mappedCount,unmappedCount:unmappedJobs.length,unmappedJobs,cityTotal:seen.size,
    registryVersion:registryData.version,registryRejected:references.length-usable.length};
}
export type GeographicCoverage=ReturnType<typeof geographicCoverage>;

/** One selector contract is shared by map dots, fallback controls and regression checks. */
export function selectedGeographicJobs(coverage:GeographicCoverage,selection:string|null):CityJob[]|null {
  if(selection==="unmapped")return coverage.unmappedJobs;
  if(selection?.startsWith("mapped:"))return coverage.cities.find(city=>"mapped:"+city.reference.id===selection)?.jobs??[];
  return null;
}
