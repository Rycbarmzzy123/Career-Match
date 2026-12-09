/**
 * Job location -> invited-test metro place, using GeoNames-derived places (src/data/metro-places-v1.json).
 * Rules: whole-field name match only; names shared with a comparable place elsewhere in the same country
 * need a region qualifier in the same clause; a named country must agree with the metro; districts fold
 * into their town; region-wide labels count for the metro but have no point. Nothing is geocoded or guessed.
 */
import data from "../data/metro-places-v1.json";
import {locationCountries} from "./market-geography";

export type MetroId="manchester"|"helsinki"|"rhein-neckar"|"london";
export const METRO_IDS:MetroId[]=["manchester","helsinki","rhein-neckar","london"];
export const METRO_LABELS:Record<MetroId,{en:string;zh:string}>={
  manchester:{en:"Greater Manchester",zh:"大曼彻斯特"},
  helsinki:{en:"Helsinki capital region",zh:"赫尔辛基首都圈"},
  "rhein-neckar":{en:"Rhine-Neckar (Mannheim)",zh:"莱茵-内卡（曼海姆）"},
  london:{en:"Greater London",zh:"大伦敦"},
};
/** Country of each metro (all places in a metro share it). */
export const METRO_COUNTRY:Record<MetroId,string>={manchester:"GB",helsinki:"FI","rhein-neckar":"DE",london:"GB"};
export const PLACES_ATTRIBUTION=data.source.attribution;
export const PLACES_VERSION=data.version;
type RawPlace={id:string;name:string;names:string[];ambiguous_names:string[];qualifiers:string[];lat:number;lon:number;population:number};
export type MetroPlace={id:string;name:string;lat:number;lon:number;population:number};
export type MetroHit={metro:MetroId;place:string|null};

export const fold=(s:string)=>s.normalize("NFKD").replace(/\p{M}/gu,"").normalize("NFKC").toLocaleLowerCase("en").replace(/ß/g,"ss").replace(/\s+/g," ").trim();
const clean=(field:string)=>fold(field)
  .replace(/^(?:office|home|remote|hybrid|on-?site)\s*(?:based)?\s*[-–—:]?\s*/,"")
  .replace(/\s*\b(?:hybrid|remote|office|on-?site|hq|headquarters|area|region)\b\s*$/,"")
  .replace(/\b\d{4,5}\b/g,"").replace(/\b[a-z]{1,2}\d{1,2}[a-z]? ?\d[a-z]{2}\b/g,"")
  .replace(/\s+/g," ").trim();

type Lookup={country:string;bbox:number[];places:Map<string,MetroPlace>;direct:Map<string,string>;qualified:Map<string,{id:string;qualifiers:string[]}[]>;areas:Set<string>};
const LOOKUP=new Map<MetroId,Lookup>();
for(const m of data.metros as {id:MetroId;country:string;bbox:number[];area_labels:string[];districts:{name:string;parent_id:string}[];places:RawPlace[]}[]){
  const l:Lookup={country:m.country,bbox:m.bbox,places:new Map(),direct:new Map(),qualified:new Map(),areas:new Set(m.area_labels.map(fold))};
  for(const p of m.places){
    l.places.set(p.id,{id:p.id,name:p.name,lat:p.lat,lon:p.lon,population:p.population});
    for(const n of p.names){const k=fold(n);if(!l.direct.has(k))l.direct.set(k,p.id);} // places are sorted by population
    for(const n of p.ambiguous_names){const k=fold(n);(l.qualified.get(k)??l.qualified.set(k,[]).get(k)!).push({id:p.id,qualifiers:p.qualifiers.map(fold)});}
  }
  for(const d of m.districts){const k=fold(d.name);if(!l.direct.has(k))l.direct.set(k,d.parent_id);}
  LOOKUP.set(m.id,l);
}
export function metroPlaces(metro:MetroId):MetroPlace[]{return[...LOOKUP.get(metro)!.places.values()];}
export function metroBounds(metro:MetroId):[number,number,number,number]{const b=LOOKUP.get(metro)!.bbox;return[b[0],b[1],b[2],b[3]];}

/** One clause, one metro: a place id, "area" for a region-wide label, or null. */
function matchClause(clause:string,l:Lookup):string|"area"|null{
  const fields=clause.split(/[,()\[\]]|\s[-–—|]\s/).map(clean).filter(Boolean);
  if(!fields.length)return null;
  const whole=fold(clause);
  // Whole fields only: "Hyde Park, London" must never become Hyde (Greater Manchester).
  for(const field of fields){
    const direct=l.direct.get(field);if(direct)return direct;
    const options=l.qualified.get(field);
    if(options){const hit=options.find(o=>o.qualifiers.some(q=>whole.includes(q)));if(hit)return hit.id;continue;}
    if(l.areas.has(field))return"area";
  }
  return null;
}
/**
 * Metros a post belongs to. A post that names several places in one metro is assigned to the first
 * one listed, so place counts within a metro never double count.
 */
export function matchMetroPlaces(location:string|null,jobCountries:readonly string[]=[]):MetroHit[]{
  if(!location?.trim())return[];
  const hits:MetroHit[]=[];
  const clauses=location.split(/[;|/]|\s+or\s+|\s+and\s+|\s+&\s+/i).map(c=>c.trim()).filter(Boolean);
  for(const [metro,l] of LOOKUP){
    if(jobCountries.length&&!jobCountries.includes(l.country))continue;
    let best:string|"area"|null=null;
    for(const clause of clauses){
      const proof=locationCountries(clause);
      // A clause that names another country (or only outside-market places) cannot be this metro.
      if(proof.countries.length&&!proof.countries.includes(l.country))continue;
      if(!proof.countries.length&&proof.outside)continue;
      const hit=matchClause(clause,l);
      if(hit&&hit!=="area"){best=hit;break;}
      if(hit==="area"&&best===null)best="area";
    }
    if(best!==null)hits.push({metro,place:best==="area"?null:best});
  }
  return hits;
}
