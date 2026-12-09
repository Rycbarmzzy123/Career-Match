import {bubbleRadius} from "./geographic-cities";
import {inMapView,screenPoint,type CityPoint,type MapPoint,type MapView} from "./map-camera";

export type MapCluster={id:string;members:CityPoint[];point:MapPoint;jobIds:string[];count:number};
function group(members:CityPoint[]):MapCluster {
  const sorted=members.slice().sort((a,b)=>a.city.reference.id.localeCompare(b.city.reference.id,"en"));
  const jobIds=[...new Set(sorted.flatMap(p=>p.city.jobs.map(j=>j.job_id)))].sort();
  // A layout-only mean of member reference points, never a new workplace/city coordinate.
  return{id:sorted.length===1?`mapped:${sorted[0].city.reference.id}`:`cluster:${sorted.map(p=>p.city.reference.id).join(".")}`,members:sorted,
    point:{x:sorted.reduce((s,p)=>s+p.point.x,0)/sorted.length,y:sorted.reduce((s,p)=>s+p.point.y,0)/sorted.length},jobIds,count:sorted.every(p=>p.city.aggregate)?sorted.reduce((n,p)=>n+p.city.count,0):jobIds.length};
}
/** Stable screen-space merging; repeated source-post IDs have exactly one owning city. */
export function clusterPoints(points:readonly CityPoint[],view:MapView):MapCluster[] {
  const seen=new Set<string>();
  const aggregated=points.some(p=>p.city.aggregate),version=points[0]?.city.aggregate?.snapshot_id;
  if(aggregated&&points.some(p=>!p.city.aggregate||p.city.aggregate.snapshot_id!==version||p.city.jobs.length||!Number.isSafeInteger(p.city.count)||p.city.count<=0))throw new Error("Mixed/invalid aggregate city partition");
  const cityHashes=new Map<string,string>();
  let groups=points.slice().sort((a,b)=>a.city.reference.id.localeCompare(b.city.reference.id,"en")).flatMap(p=>{
    if(aggregated){const prior=cityHashes.get(p.city.reference.id);if(prior&&prior!==p.city.aggregate!.membership_hash)throw new Error("Conflicting duplicate city partition");if(prior)return[];cityHashes.set(p.city.reference.id,p.city.aggregate!.membership_hash);return inMapView(p.point,view)?[group([p])]:[];}
    const jobs=p.city.jobs.filter(j=>{if(seen.has(j.job_id))return false;seen.add(j.job_id);return true;});
    return jobs.length&&inMapView(p.point,view)?[group([{...p,city:{...p.city,jobs,count:jobs.length}}])]:[];
  });
  let changed=true;
  while(changed){
    changed=false;
    outer:for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++){
      const a=screenPoint(groups[i].point,view),b=screenPoint(groups[j].point,view);
      if(Math.hypot(a.x-b.x,a.y-b.y)<=Math.max(22,bubbleRadius(groups[i].count))+Math.max(22,bubbleRadius(groups[j].count))+8){
        groups[i]=group([...groups[i].members,...groups[j].members]);groups.splice(j,1);changed=true;break outer;
      }
    }
  }
  return groups.sort((a,b)=>a.id.localeCompare(b.id,"en"));
}
export function hitClusters(groups:readonly MapCluster[],view:MapView,pointer:MapPoint,coarse:boolean) {
  return groups.filter(g=>{const p=screenPoint(g.point,view);return Math.hypot(p.x-pointer.x,p.y-pointer.y)<=Math.max(coarse?22:12,bubbleRadius(g.count));});
}
