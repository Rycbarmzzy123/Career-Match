"use client";
/**
 * Interactive Job Map for the three invited-test metros. Self-hosted vector basemap (PMTiles via
 * /api/map-tiles), place points from GeoNames, job counts/pages from /api/jobs. No third-party requests.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import {translator} from "@/lib/translate";
import {useEffect,useRef,useState} from "react";
import {AttributionControl,LngLatBounds,Map as MapLibreMap,Marker,NavigationControl,addProtocol,setWorkerUrl} from "maplibre-gl";
import {Protocol} from "pmtiles";
import {layers,namedFlavor} from "@protomaps/basemaps";
import {fetchPublic} from "@/lib/public-client";
import {ATS_LABELS} from "@/lib/public-jobs";
import type {ConsumerMetro,ConsumerPage,ConsumerSummary} from "@/lib/consumer-jobs";
import {TrackerControl} from "./applications-tracker";
import {SourceCredit} from './source-credit';

const METROS=[{id:"manchester",en:"Greater Manchester",zh:"大曼彻斯特"},{id:"helsinki",en:"Helsinki capital region",zh:"赫尔辛基首都圈"},{id:"rhein-neckar",en:"Rhine-Neckar (Mannheim)",zh:"莱茵-内卡（曼海姆）"},{id:"london",en:"Greater London",zh:"大伦敦"}] as const;
const TWO_CITY=process.env.NEXT_PUBLIC_CAREERMATCH_LOCAL_LICENSED==='1'||process.env.NEXT_PUBLIC_CAREERMATCH_PUBLIC_BETA==='1';
const ACTIVE_METROS=METROS.filter(m=>!TWO_CITY||m.id!=='helsinki');
type MetroId=typeof METROS[number]["id"];
const ATTRIBUTION='<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a> · <a href="https://protomaps.com" target="_blank" rel="noopener noreferrer">Protomaps</a> · <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a>';

let protocolReady=false;
function ensureMapRuntime(){
  if(protocolReady)return;
  setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
  // pmtiles 4.5 types `data` as unknown for TileJSON responses; at runtime it is the documented MapLibre v4+ handler.
  addProtocol("pmtiles",new Protocol({metadata:true}).tilev4 as unknown as Parameters<typeof addProtocol>[1]);
  protocolReady=true;
}
// Only Latin glyph ranges are self-hosted, so map labels stay in English/local names in every UI language.
function styleFor(metro:MetroId){
  const origin=window.location.origin;
  return{version:8 as const,glyphs:`${origin}/maps/fonts/{fontstack}/{range}.pbf`,sprite:`${origin}/maps/sprites/v4/light`,
    sources:{protomaps:{type:"vector" as const,url:`pmtiles://${origin}/api/map-tiles/${metro}`,attribution:ATTRIBUTION}},
    layers:layers("protomaps",namedFlavor("light"),{lang:"en"})};
}
function readHash():{metro?:MetroId;place?:string}{
  const h=new URLSearchParams(window.location.hash.slice(1)),metro=h.get("metro"),place=h.get("place");
  return{metro:ACTIVE_METROS.some(m=>m.id===metro)?metro as MetroId:undefined,place:place&&/^(\d{1,12}|area)$/.test(place)?place:undefined};
}
function writeHash(metro:MetroId,place:string|null){
  const h=new URLSearchParams({metro});if(place)h.set("place",place);
  window.history.replaceState(window.history.state,"",`${window.location.pathname}${window.location.search}#${h}`);
}
const reducedMotion=()=>window.matchMedia?.("(prefers-reduced-motion: reduce)").matches??false;

export default function MetroJobMap({feed,locale}:{feed:ConsumerSummary;locale:string}){
  const t=translator(locale);
  const [metro,setMetro]=useState<MetroId>(()=>readHash().metro??(TWO_CITY?'rhein-neckar':"helsinki")),[place,setPlace]=useState<string|null>(()=>readHash().place??null);
  const [view,setView]=useState<ConsumerMetro|null>(null),[viewError,setViewError]=useState(""),[mapError,setMapError]=useState("");
  const [query,setQuery]=useState(""),[search,setSearch]=useState(""),[offset,setOffset]=useState(0);
  const [page,setPage]=useState<ConsumerPage|null>(null),[pageError,setPageError]=useState(""),[pageBusy,setPageBusy]=useState(false);
  const container=useRef<HTMLDivElement>(null),mapRef=useRef<MapLibreMap|null>(null),markers=useRef<Map<string,{marker:Marker;el:HTMLButtonElement}>>(new Map());
  const listHeading=useRef<HTMLHeadingElement>(null);

  // Aggregates for the chosen metro (also returns counts for all three tabs).
  useEffect(()=>{const abort=new AbortController();setView(null);setViewError("");
    void fetchPublic<ConsumerMetro>({view:"metro",snapshot:feed.snapshot_id,metro},abort.signal).then(v=>{if(!abort.signal.aborted)setView(v);}).catch(e=>{if(!abort.signal.aborted)setViewError(e.message);});
    return()=>abort.abort();},[feed.snapshot_id,metro]);

  // One map per metro: its own basemap archive and bounds.
  useEffect(()=>{
    if(!container.current)return;
    ensureMapRuntime();setMapError("");
    const map=new MapLibreMap({container:container.current,style:styleFor(metro),attributionControl:false,dragRotate:false,pitchWithRotate:false,minZoom:7,maxZoom:15,renderWorldCopies:false});
    map.addControl(new NavigationControl({showCompass:false}),"top-right");
    map.addControl(new AttributionControl({compact:true}),"bottom-right");
    map.touchZoomRotate.disableRotation();
    map.on("error",e=>{const message=(e.error as Error|undefined)?.message??"";if(/pmtiles|map-tiles|Failed to fetch|416|404/i.test(message))setMapError(t("The basemap could not be loaded. Job lists below still work.","底图无法加载，下方职位列表仍可使用。"));});
    mapRef.current=map;
    return()=>{markers.current.forEach(m=>m.marker.remove());markers.current.clear();map.remove();mapRef.current=null;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[metro,locale]);

  // Fit to the region when its aggregate arrives; restrict panning to the extracted basemap.
  useEffect(()=>{
    const map=mapRef.current;if(!map||!view||view.metro!==metro)return;
    const [w,s,e,n]=view.bounds,pad=0.15;
    map.setMaxBounds([[w-pad,s-pad/2],[e+pad,n+pad/2]]);
    const bounds=new LngLatBounds([w,s],[e,n]);
    if(view.places.length){const b=new LngLatBounds();view.places.forEach(p=>b.extend([p.lon,p.lat]));if(view.places.length>1)bounds.setSouthWest(b.getSouthWest()).setNorthEast(b.getNorthEast());else{map.jumpTo({center:[view.places[0].lon,view.places[0].lat],zoom:11});return;}}
    map.fitBounds(bounds,{padding:48,maxZoom:12,animate:!reducedMotion()});
  },[view,metro]);

  // Markers: one accessible button per place; area grows with the post count.
  useEffect(()=>{
    const map=mapRef.current;markers.current.forEach(m=>m.marker.remove());markers.current.clear();
    if(!map||!view||view.metro!==metro)return;
    for(const p of view.places){
      const el=document.createElement("button");el.type="button";el.className="metro-marker";
      const size=Math.round(26+10*Math.sqrt(p.count));el.style.setProperty("--size",`${Math.min(size,96)}px`);
      el.textContent=String(p.count);
      el.setAttribute("aria-label",translator(locale)(`${p.name}: ${p.count} jobs at ${p.employers} employers`,`${p.name}：${p.count} 条职位，${p.employers} 家公司`));
      el.addEventListener("click",ev=>{ev.stopPropagation();choose(p.id);});
      const marker=new Marker({element:el,anchor:"center"}).setLngLat([p.lon,p.lat]).addTo(map);
      markers.current.set(p.id,{marker,el});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[view,metro,locale]);

  useEffect(()=>{markers.current.forEach((m,id)=>m.el.classList.toggle("selected",id===place));writeHash(metro,place);},[place,metro,view]);

  // Job page for the selection (a place, region-wide posts, or the whole metro) and search text.
  useEffect(()=>{const abort=new AbortController();setPage(null);setPageError("");
    if(!view||view.metro!==metro)return()=>abort.abort();
    setPageBusy(true);
    const params:Record<string,string|number>={view:"page",snapshot:feed.snapshot_id,metro,place:place??"all",offset,limit:20};if(search)params.q=search;
    void fetchPublic<ConsumerPage>(params,abort.signal).then(p=>{if(!abort.signal.aborted)setPage(p);}).catch(e=>{if(!abort.signal.aborted)setPageError(e.message);}).finally(()=>{if(!abort.signal.aborted)setPageBusy(false);});
    return()=>abort.abort();},[feed.snapshot_id,metro,place,offset,search,view]);

  function choose(id:string|null){
    setPlace(id);setOffset(0);
    const p=id&&view?.places.find(x=>x.id===id),map=mapRef.current;
    if(p&&map)map.easeTo({center:[p.lon,p.lat],zoom:Math.max(map.getZoom(),11),duration:reducedMotion()?0:500});
    requestAnimationFrame(()=>listHeading.current?.focus());
  }
  function switchMetro(id:MetroId){if(id===metro)return;setMetro(id);setPlace(null);setOffset(0);setQuery("");setSearch("");}

  const label=METROS.find(m=>m.id===metro)!,selected=view?.places.find(p=>p.id===place);
  const heading=place==="area"?t("Region-wide posts (no specific town)","区域范围岗位（未写明具体城镇）"):selected?selected.name:t(`All jobs in ${label.en}`,`${label.zh}全部职位`);
  return <section className="panel metro-map-panel" aria-labelledby="metro-map-heading">
    <div className="metro-map-top">
      <h2 id="metro-map-heading">{t("Explore by town","按城镇浏览")}</h2>
      <div className="metro-tabs" role="tablist" aria-label={t("Choose a region","选择地区")}>
        {ACTIVE_METROS.map(m=><button key={m.id} type="button" role="tab" aria-selected={m.id===metro} className={m.id===metro?"active":""} onClick={()=>switchMetro(m.id)}>
          <span>{t(m.en,m.zh)}</span><strong>{view?.metro_counts[m.id]??"…"}</strong></button>)}
      </div>
    </div>
    <div className="metro-map-body">
      <div className="metro-map-canvas">
        <div ref={container} className="metro-map-container" aria-label={t(`Map of ${label.en}`,`${label.zh}地图`)} role="region"/>
        {mapError&&<p className="error metro-map-error" role="alert">{mapError}</p>}
        {view&&view.total===0&&<div className="metro-map-empty" role="status"><strong>{t("No current posts from connected sources here yet.","这里暂时没有来自已接入来源的当前职位。")}</strong><span>{t("This is a source-coverage gap, not a statement about the local job market.","这是来源覆盖的缺口，不代表当地没有岗位。")}</span></div>}
      </div>
      <aside className="metro-side" aria-label={t("Places and jobs","地点与职位")}>
        <form className="metro-search" role="search" onSubmit={e=>{e.preventDefault();setSearch(query.trim());setOffset(0);}}>
          <label className="sr-only" htmlFor="metro-search-input">{t("Search jobs in this region","在本地区搜索职位")}</label>
          <input id="metro-search-input" type="search" value={query} maxLength={100} onChange={e=>{setQuery(e.target.value);if(!e.target.value)setSearch("");}} placeholder={t(`Search ${view?.total??""} jobs in ${label.en}`,`在${label.zh}的 ${view?.total??""} 条职位中搜索`)}/>
          <button type="submit" className="primary compact">{t("Search","搜索")}</button>
        </form>
        {viewError&&<p className="error" role="alert">{viewError}</p>}
        {!view&&!viewError&&<p className="helper" role="status">{t("Loading region…","正在读取地区…")}</p>}
        {view&&<>
          <p className="helper">{t(`${view.total} jobs · ${view.places.length} towns on the map`,`${view.total} 条职位 · 地图上 ${view.places.length} 个城镇`)}{view.area>0?t(` · ${view.area} region-wide`,` · ${view.area} 条区域范围`):""}</p>
          <ul className="metro-places">
            <li><button type="button" aria-pressed={place===null} onClick={()=>choose(null)}><span>{t("All towns","全部城镇")}</span><strong>{view.total}</strong></button></li>
            {view.places.map(p=><li key={p.id}><button type="button" aria-pressed={place===p.id} onClick={()=>choose(p.id)}><span>{p.name}<small>{t(`${p.employers} employers`,`${p.employers} 家公司`)}</small></span><strong>{p.count}</strong></button></li>)}
            {view.area>0&&<li><button type="button" aria-pressed={place==="area"} onClick={()=>choose("area")}><span>{t("Region-wide","区域范围")}<small>{t("No specific town in the post","职位未写明具体城镇")}</small></span><strong>{view.area}</strong></button></li>}
          </ul>
        </>}
        <div className="metro-jobs">
          <h3 ref={listHeading} tabIndex={-1}>{heading}{search?t(` · “${search}”`,` · “${search}”`):""}</h3>
          {pageBusy&&<p className="helper" role="status">{t("Loading jobs…","正在读取职位…")}</p>}
          {pageError&&<p className="error" role="alert">{pageError}</p>}
          {page&&!page.total&&<p className="helper">{search?t("No jobs match this search here.","此处没有符合搜索的职位。"):t("No current jobs here.","此处没有当前职位。")}</p>}
          {page&&page.total>0&&<>
            <p className="helper" role="status">{page.offset+1}–{page.offset+page.jobs.length} / {page.total}</p>
            <ul className="metro-job-list">{page.jobs.map(job=><li key={job.job_id}>
              <a className="batch-title" href={job.source_url} target="_blank" rel="noopener noreferrer">{job.title}<span aria-hidden="true"> ↗</span><span className="sr-only">{t(" — official job page, opens a new tab"," — 官方职位页，在新标签页打开")}</span></a>
              <p className="job-meta">{job.company} · {job.location??t("Location unknown","地点未知")}</p>
              <SourceCredit job={job} locale={locale}/>
              <TrackerControl job={job} locale={locale}/>
            </li>)}</ul>
            <div className="metro-pager"><button type="button" className="secondary compact" disabled={!offset||pageBusy} onClick={()=>setOffset(Math.max(0,offset-20))}>{t("Previous","上一页")}</button><button type="button" className="secondary compact" disabled={page.next_offset===null||pageBusy} onClick={()=>setOffset(page.next_offset!)}>{t("Next","下一页")}</button></div>
          </>}
        </div>
      </aside>
    </div>
    <p className="helper">{t("Points mark town centres, not workplace addresses. Remote jobs are not shown. Connected sources only.","圆点为城镇中心位置，不是工作地址；不显示远程岗位，仅含已接入来源。")}</p>
  </section>;
}
