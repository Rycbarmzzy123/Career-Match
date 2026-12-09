/** Offline public dated source fixture only; no ATS/browser/HTTP calls. */
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {marketGeography,MARKET_COUNTRIES} from "../src/lib/market-geography";
import {cameraView,cityPoints,fitPointCamera} from "../src/lib/map-camera";
import {clusterPoints} from "../src/lib/map-clusters";
const sourcePath="../evidence/engineering/ENG-009_2026-10-18/source-check.json";
const bytes=readFileSync(sourcePath),source=JSON.parse(bytes.toString("utf8"));
const feed={jobs:source.records,stale_jobs:[],boards:source.boards};
const all=marketGeography(feed),points=cityPoints(all.geography.cities);
assert.equal(all.originalTotals.current,all.eligible.length+all.uncertain.length+all.outOfScope.length);
assert.equal(all.eligible.length,all.geography.mappedCount+all.unmapped.length);
const viewChecks=[{width:1180,height:650},{width:340,height:480}].map(size=>{
  const groups=clusterPoints(points,cameraView(fitPointCamera(points.map(p=>p.point)),size));
  const ids=groups.flatMap(g=>g.jobIds);
  assert.equal(ids.length,new Set(ids).size);assert.equal(ids.length,all.geography.mappedCount);
  return{size,clusters:groups.filter(g=>g.members.length>1).length,displayed_bubbles:groups.length,unique_mapped_posts:ids.length};
});
const countries=MARKET_COUNTRIES.map(country=>{
  const selected=marketGeography(feed,country.code);
  assert.equal(selected.eligible.length,all.countryCounts.get(country.code));
  assert.equal(selected.geography.mappedCount+selected.unmapped.length,selected.eligible.length);
  return{...country,eligible:selected.eligible.length,mapped:selected.geography.mappedCount,unmapped:selected.unmapped.length};
});
const report={checked_at:new Date().toISOString(),source_path:sourcePath,source_sha256:createHash("sha256").update(bytes).digest("hex"),source_dated:"2026-10-18; offline historic public observations, not 21-Oct current supply",live_requests:0,
  total:all.originalTotals.current,eligible:all.eligible.length,mapped:all.geography.mappedCount,unmapped:all.unmapped.length,uncertain:all.uncertain.length,out_of_scope:all.outOfScope.length,countries,viewChecks};
writeFileSync("../evidence/engineering/ENG-015_2026-10-21/offline-market-verification.json",JSON.stringify(report,null,2));
console.log(JSON.stringify({total:report.total,eligible:report.eligible,mapped:report.mapped,unmapped:report.unmapped,uncertain:report.uncertain,out_of_scope:report.out_of_scope,views:viewChecks}));
