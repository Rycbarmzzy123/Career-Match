/** Pilot points come exclusively from the existing reviewed GeoNames place registry. */
import {matchMetroPlaces,metroPlaces,type MetroId} from './metro-places';
import type {PublicJob} from './public-jobs';
import {supportedJobMetroHits} from './pilot-location';
export const PILOTS=[{id:'mannheim',name:'Mannheim',country:'DE',metro:'rhein-neckar'},{id:'manchester',name:'Manchester',country:'GB',metro:'manchester'}] as const;
export type PilotId=typeof PILOTS[number]['id'];
export const physical=(j:PublicJob)=>['onsite','hybrid','non_remote'].includes(j.work_mode??'unknown');
function distance(a:{lat:number;lon:number},b:{lat:number;lon:number}){const rad=Math.PI/180,dlat=(b.lat-a.lat)*rad,dlon=(b.lon-a.lon)*rad;return 6371*2*Math.asin(Math.sqrt(Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlon/2)**2));}
export function pilotArea(job:PublicJob,id:PilotId):'city'|'nearby'|null{
 const p=PILOTS.find(p=>p.id===id)!;if(job.work_mode==='remote'||job.location_kind==='multi'||!job.countries.includes(p.country))return null;
 const places=metroPlaces(p.metro as MetroId),centre=places.find(v=>v.name===p.name),hit=supportedJobMetroHits(job).find(h=>h.metro===p.metro),place=places.find(v=>v.id===hit?.place);
 if(!centre||!place)return null;if(place.id===centre.id)return'city';return distance(centre,place)<=30?'nearby':null;
}
export function pilotCounts(jobs:PublicJob[]){return PILOTS.map(p=>({id:p.id,name:p.name,country:p.country,city_inventory:jobs.filter(j=>pilotArea(j,p.id)==='city').length,nearby_inventory:jobs.filter(j=>pilotArea(j,p.id)==='nearby').length,city:jobs.filter(j=>physical(j)&&pilotArea(j,p.id)==='city').length,nearby_30km:jobs.filter(j=>physical(j)&&pilotArea(j,p.id)==='nearby').length,unknown_mode:jobs.filter(j=>j.work_mode==='unknown'&&pilotArea(j,p.id)!==null).length,remote_in_physical_count:0}));}
