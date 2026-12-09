/** Pure source/geometry audit. Does not access a page, DOM, browser or network. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {aggregateCityDensity} from "../src/lib/city-density";
import {geographicCoverage,selectedGeographicJobs} from "../src/lib/geographic-cities";
import {cameraView,centreCamera,cityPoints,fitCamera,hitCities,inMapView,screenPoint,targetRadius,type MapCamera} from "../src/lib/map-camera";
const previous="../evidence/engineering/ENG-009_2026-10-18/",output="../evidence/engineering/ENG-010_2026-10-18/";
const bytes=readFileSync(previous+"source-check.json"),source=JSON.parse(bytes.toString());
const density=aggregateCityDensity({jobs:source.records,stale_jobs:[],boards:source.boards}),coverage=geographicCoverage(density);
const expected=JSON.parse(readFileSync(previous+"geographic-verification.json","utf8"));
assert.equal(coverage.mappedCount,expected.mapped);assert.equal(coverage.unmappedCount,expected.unmapped_city);
assert.equal(coverage.mappedCount+coverage.unmappedCount+density.totals.multi+density.totals.remote+density.totals.unknown,density.totals.current);
for(const city of coverage.cities){
  const row=expected.cities.find((c:{id:string})=>c.id===city.reference.id);
  assert.deepEqual(selectedGeographicJobs(coverage,`mapped:${city.reference.id}`)?.map(j=>j.job_id),row.job_ids);
}
const points=cityPoints(coverage.cities);
const pairs=points.flatMap((a,i)=>points.slice(i+1).map(b=>({a,b,distance:Math.hypot(a.point.x-b.point.x,a.point.y-b.point.y)}))).sort((a,b)=>a.distance-b.distance);
assert.equal(pairs.length,253);
const difficult=[["Ferrara","Verona"],["Milan","Verona"],["Paris","London"],["Paris","Amsterdam"],["Amsterdam","Wuppertal"],["Berlin","Munich"]];
const cases=[{name:"expanded desktop design minimum",viewport:{width:1280,height:800},canvas:{width:1180,height:560},zoom:4 as const},{name:"narrow design minimum",viewport:{width:390,height:844},canvas:{width:330,height:420},zoom:16 as const}].map(item=>{
  for(const city of points){
    const view=cameraView(centreCamera({...fitCamera("europe"),zoom:item.zoom},city.point),item.canvas);
    assert.ok(hitCities(points,view,screenPoint(city.point,view),true).some(hit=>hit.city.reference.id===city.city.reference.id));
  }
  const selectedPairs=difficult.map(names=>{
    const a=points.find(p=>p.city.reference.city===names[0])!,b=points.find(p=>p.city.reference.city===names[1])!;
    const camera=centreCamera({...fitCamera("europe"),zoom:item.zoom} as MapCamera,{x:(a.point.x+b.point.x)/2,y:(a.point.y+b.point.y)/2}),view=cameraView(camera,item.canvas);
    const screenA=screenPoint(a.point,view),screenB=screenPoint(b.point,view),distance=Math.hypot(screenA.x-screenB.x,screenA.y-screenB.y);
    const edgeGap=distance-targetRadius(a.city.count,true)-targetRadius(b.city.count,true);
    assert.ok(inMapView(a.point,view)&&inMapView(b.point,view)&&edgeGap>=4,names.join("/"));
    return {cities:names,ids:[a.city.reference.id,b.city.reference.id],counts:[a.city.count,b.city.count],distance_px:distance,coarse_target_edge_gap_px:edgeGap,both_in_recentered_view:true};
  });
  return {...item,classification:"ASSUMED canvas dimensions; NOT a DOM measurement",all_23_city_target_centres_selectable_or_included_in_chooser:true,pairs:selectedPairs};
});
const result={checked_at_utc:new Date().toISOString(),classification:"STATIC ENGINEERING GEOMETRY ONLY; not browser clicks, visual comfort or performance",source_checked_at:source.checked_at,snapshot_id:source.snapshot_id,source_file_sha256:createHash("sha256").update(bytes).digest("hex"),
  points:points.length,pairs_checked:pairs.length,totals:density.totals,mapped:coverage.mappedCount,unmapped_city:coverage.unmappedCount,exact_supported_job_sets:"PASS all 23 against retained ENG009 source evidence",all_pair_geometry_sha256:createHash("sha256").update(JSON.stringify(pairs.map(p=>[p.a.city.reference.id,p.b.city.reference.id,p.distance]))).digest("hex"),closest_pair:{cities:[pairs[0].a.city.reference.city,pairs[0].b.city.reference.city],svg_distance:pairs[0].distance},cases,
  layout_model:{classification:"CSS rule arithmetic, not measured rendered rectangles; toolbar wrapping and browser acceptance pending",desktop_1280x800:{normal_svg_width_assumed:958,normal_height_from_clamp:520,expanded_inner_width:1222,expanded_map_min_height:560,old_drawable_area_upper_bound:902*451,expanded_min_area_ratio_to_old_upper_bound:1222*560/(902*451)},narrow_390x844:{normal_svg_width:352,normal_height_from_clamp:506.4,expanded_inner_width:352,expanded_map_min_height:420},note:"Native dialog overrides viewport insets/default max sizes; actual SVG uses ResizeObserver/getBoundingClientRect in the app. No actual DOM dimensions were observed."},
  browser_status:"BLOCKED existing origin denial; no retry or substitute browser",human_acceptance:"pending"};
writeFileSync(output+"geometry-check.json",JSON.stringify(result,null,2));
console.log(JSON.stringify({points:result.points,pairs_checked:result.pairs_checked,mapped:result.mapped,unmapped_city:result.unmapped_city,cases:cases.map(c=>({name:c.name,closest_pair:c.pairs[0]})),browser_status:result.browser_status},null,2));
