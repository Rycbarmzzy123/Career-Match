/** Reconcile the captured real public-source metadata. No network or candidate data. */
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {aggregateCityDensity, classifyLocation} from "../src/lib/city-density";
const folder="../evidence/engineering/ENG-006_2026-10-18/";
const source=JSON.parse(readFileSync(folder+"source-location-check.json","utf8"));
assert.notEqual(source.status,"unavailable","Unavailable sources cannot establish a successful real-location check");
const result=aggregateCityDensity({jobs:source.records,stale_jobs:[],boards:source.boards});
const {totals}=result;
assert.equal(totals.current,source.records.length);
assert.equal(totals.current,totals.city+totals.multi+totals.remote+totals.unknown);
const assigned=[...result.cities.flatMap(city=>city.jobs),...Object.values(result.buckets).flat()];
assert.equal(new Set(assigned.map(job=>job.job_id)).size,totals.current);
for(const group of result.cities)for(const job of group.jobs){
  assert.equal(classifyLocation(job.location).city,group.name);
  assert.ok(source.records.some((original:{job_id:string;location:string|null;source_url:string})=>original.job_id===job.job_id&&original.location===job.location&&original.source_url===job.source_url));
}
const checked={source_checked_at:source.checked_at,source_status:source.status,snapshot_id:source.snapshot_id,totals,
  cities:result.cities.map(city=>({name:city.name,count:city.count,sample:city.jobs[0]})),
  buckets:Object.fromEntries(Object.entries(result.buckets).map(([kind,jobs])=>[kind,{count:jobs.length,locations:[...new Set(jobs.map(job=>job.location))]}])),
  invariants:"PASS: partition, unique membership, city labels and original job links reconcile; no browser interaction claimed"};
writeFileSync(folder+"aggregation-check.json",JSON.stringify(checked,null,2));
console.log(JSON.stringify({source_checked_at:source.checked_at,source_status:source.status,totals,cities:checked.cities.map(({name,count})=>({name,count})),invariants:"PASS"},null,2));
