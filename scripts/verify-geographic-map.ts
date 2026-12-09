/** Verify real public metadata, pinned geometry and registry provenance without a browser/network. */
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {aggregateCityDensity,type CityJob} from "../src/lib/city-density";
import {CITY_REGISTRY,geographicCoverage,projectReference,referenceIsUsable,selectedGeographicJobs} from "../src/lib/geographic-cities";
const folder="../evidence/engineering/ENG-009_2026-10-18/";
const source=JSON.parse(readFileSync(folder+"source-check.json","utf8"));
const selections=JSON.parse(readFileSync(folder+"gazetteer-selection.json","utf8"));
const provenance=JSON.parse(readFileSync(folder+"asset-provenance.json","utf8"));
assert.notEqual(source.status,"unavailable");
const density=aggregateCityDensity({jobs:source.records,stale_jobs:[],boards:source.boards});
const coverage=geographicCoverage(density),originals=new Map<string,CityJob>(source.records.map((job:CityJob)=>[job.job_id,job]));
assert.equal(coverage.mappedCount+coverage.unmappedCount,density.totals.city);
assert.equal(coverage.mappedCount+coverage.unmappedCount+density.totals.multi+density.totals.remote+density.totals.unknown,density.totals.current);
const ids=coverage.cities.flatMap(city=>city.jobs.map(job=>job.job_id));
assert.equal(new Set([...ids,...coverage.unmappedJobs.map(job=>job.job_id)]).size,density.totals.city);
for(const reference of CITY_REGISTRY.cities){
  assert.ok(referenceIsUsable(reference));
  const selected=selections.find((entry:{city:string})=>entry.city===reference.city);
  assert.equal(selected.status,"supported");assert.equal(selected.candidates.length,1);
  const candidate=selected.candidates[0];
  for(const key of ["id","country","admin1","admin2","latitude","longitude"] as const)assert.equal(reference[key],candidate[key],`${reference.city} ${key}`);
  for(const evidence of reference.evidence){const original=originals.get(evidence.job_id)!;assert.ok(original);assert.equal(evidence.location,original.location);assert.equal(evidence.board,original.board_token);assert.equal(evidence.url,original.source_url);}
}
for(const city of coverage.cities){
  assert.equal(city.count,city.jobs.length);assert.ok(projectReference(city.reference.latitude,city.reference.longitude));
  assert.deepEqual(selectedGeographicJobs(coverage,"mapped:"+city.reference.id)?.map(job=>job.job_id),city.jobs.map(job=>job.job_id));
  const allowed=new Set(CITY_REGISTRY.cities.find(r=>r.id===city.reference.id)!.evidence.map(evidence=>evidence.location.trim().toLocaleLowerCase()));
  for(const job of city.jobs){
    const original=originals.get(job.job_id)!;assert.equal(original.location,job.location);assert.equal(original.source_url,job.source_url);
    assert.ok((job.location??"").split(/;|\|/).every(part=>allowed.has(part.trim().toLocaleLowerCase())),job.job_id);
  }
}
const svg=readFileSync("src/data/maps/ne-land-110m-9e0729ee.svg");
assert.equal(createHash("sha256").update(svg).digest("hex"),provenance.land.svg_sha256);
assert.equal(provenance.land.sha256,"9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9");
assert.doesNotMatch(svg.toString(),/<script|(?:href|src)=|javascript:/i);
assert.match(svg.toString(),/viewBox="0 0 1000 500"/);
assert.ok(readFileSync("src/data/city-reference-v1.json").length<=20*1024);
const result={source_checked_at:source.checked_at,snapshot_id:source.snapshot_id,source_status:source.status,totals:density.totals,mapped:coverage.mappedCount,unmapped_city:coverage.unmappedCount,mapped_cities:coverage.cities.length,registry_rejected:coverage.registryRejected,
  cities:coverage.cities.map(city=>({id:city.reference.id,city:city.reference.city,country:city.reference.country,count:city.count,latitude:city.reference.latitude,longitude:city.reference.longitude,job_ids:city.jobs.map(job=>job.job_id)})),
  unmapped_locations:[...new Set(coverage.unmappedJobs.map(job=>job.location))],checks:"PASS: per-post qualified identities, source links, unique partition, selected IDs, source/gazetteer provenance and pinned local SVG; no browser or geographic ground survey claimed"};
writeFileSync(folder+"geographic-verification.json",JSON.stringify(result,null,2));
console.log(JSON.stringify({...result,cities:result.cities.map(({city,country,count})=>({city,country,count}))},null,2));
