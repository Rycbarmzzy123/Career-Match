/** Shared city evidence for inventory, map and query membership. Coordinates reuse reviewed GeoNames places. */
import {matchMetroPlaces,metroPlaces,type MetroHit,type MetroId,fold} from './metro-places';
import type {MapCityReference} from './geographic-cities';
import data from '../data/metro-places-v1.json';
import type {PublicJob} from './public-jobs';
import {aldiLocationEvidence,MANNHEIM_POSTAL_EVIDENCE} from './mannheim-postal';
const pilots=[{metro:'rhein-neckar',id:'2873891',country:'DE',name:'Mannheim'},{metro:'manchester',id:'2643123',country:'GB',name:'Manchester'}] as const;
const german=new Set(['mannheim','bw','de','deutschland','germany','baden-wurttemberg','baden-wuerttemberg','baden']);
const british=new Set(['manchester','didsbury','chorlton','wythenshawe','manchester airport','england','greater manchester','united kingdom','uk','gb']);
function supportedPilot(location:string,country:string){
 const value=fold(location).replace(/\s*\((?:hybrid|on-site|onsite)\)\s*$/,'');
 if(/[;|]|\s\/\s|\s+(?:or|and|&)\s+/.test(value))return false;
 const fields=value.split(/[,()]/).map(s=>s.trim()).filter(Boolean);
 if(country==='DE'){
  // An explicit Mannheim/postcode pair may include an employer-verified borough.
  const normalized=fields.map(s=>s.replace(/^68\d{3}\s+mannheim(?:[-/][\p{L}-]+)?$/u,'mannheim').replace(/^mannheim[-/](?:lindenhof|kafertal|rheinau)$/,'mannheim'));
  return normalized.includes('mannheim')&&normalized.every(s=>german.has(s)||/^68\d{3}$/.test(s));
 }
 const normalized=fields.map(s=>s.replace(/\b[a-z]{1,2}\d{1,2}[a-z]?\s*\d[a-z]{2}\b/g,'').trim()).filter(Boolean);
 return normalized.some(s=>['manchester','didsbury','chorlton','wythenshawe','manchester airport'].includes(s))&&normalized.every(s=>british.has(s));
}
export function supportedMetroHits(location:string|null,countries:readonly string[]):MetroHit[]{
 if(!location)return[];
 const fields=location.split(/[,()]/).map(fold);
 return matchMetroPlaces(location,countries).map(hit=>{
  // City-proper inventory follows the registry's explicit borough membership,
  // even where GeoNames also has a separate populated-place point for a borough.
  const district=data.metros.find(m=>m.id===hit.metro)?.districts.find(d=>pilots.some(p=>p.metro===hit.metro&&p.id===d.parent_id)&&fields.includes(fold(d.name)));
  return district?{...hit,place:district.parent_id}:hit;
 }).filter(hit=>{
  const pilot=pilots.find(p=>p.metro===hit.metro&&p.id===hit.place);
  return !pilot||countries.includes(pilot.country)&&supportedPilot(location,pilot.country);
 });
}
// Index rows are immutable within a snapshot, so a job's metro hits are computed once per row object.
// (Map views check every place against every row; London has ~400 places and thousands of rows.)
const HITS=new WeakMap<object,MetroHit[]>();
/** Only the reviewed employer row plus an exact independent postal witness can resolve its RP conflict. */
export function supportedJobMetroHits(job:Pick<PublicJob,'location'|'countries'|'source'|'source_id'|'source_url'|'postal_code'|'raw_admin1'|'admin1_conflict'|'city_evidence_url'>):MetroHit[]{
 const cached=HITS.get(job);if(cached)return cached;
 const proof=aldiLocationEvidence(job.location??'');
 const supported=job.source==='official_html'&&job.source_id==='official:aldi-sued:mannheim'&&/^https:\/\/jobs\.aldi-sued\.de\/Karriere\/job\/.+\/\d+\/$/.test(job.source_url)&&proof.raw_admin1==='RP'&&job.raw_admin1==='RP'&&job.admin1_conflict===true&&job.postal_code===proof.postal_code&&proof.city_evidence_url===MANNHEIM_POSTAL_EVIDENCE&&job.city_evidence_url===MANNHEIM_POSTAL_EVIDENCE;
 const hits=supported?supportedMetroHits(`Mannheim, Germany, ${proof.postal_code}`,job.countries):supportedMetroHits(job.location,job.countries);
 HITS.set(job,hits);return hits;
}
export function pilotMapReferences():MapCityReference[]{return pilots.map(p=>{const place=metroPlaces(p.metro as MetroId).find(v=>v.id===p.id)!;return{id:p.id,city:p.name,country:p.country,latitude:place.lat,longitude:place.lon,source_url:`https://www.geonames.org/${p.id}/`};});}
