"use client";

import {useCallback,useEffect,useId,useRef,useState} from "react";
import {bubbleRadius,isLocalMapAsset,type GeographicCity} from "@/lib/geographic-cities";
import {cameraView,centreCamera,cityPoints,finishMapClose,fitCamera,fitPointCamera,focusPoints,resizeCamera,inMapView,panCamera,zoomCamera,type CityPoint,type MapCamera,type MapCloseAction,type MapSize} from "@/lib/map-camera";

import {MapSurface} from "./map-surface";
import type {MapCluster} from "@/lib/map-clusters";

type MapProps={cities:readonly GeographicCity[];basemapUrl:string;selected:string|null;onSelect:(selection:string)=>void;locale:string;viewKey?:string};
const INITIAL_SIZE={width:900,height:520}; // Before measurement only; not browser evidence.
const label=(city:GeographicCity)=>`${city.reference.city} (${city.reference.country}) · ${city.count}`;

function BubbleLegend({locale}:{locale:string}) {
  return <div className="map-bubble-legend" aria-label={locale==="zh"?"气泡面积图例":"Bubble area legend"}><svg viewBox="0 0 190 52" width="190" height="52" aria-hidden="true">{[1,10,50].map((count,index)=><g key={count}><circle cx={25+index*63} cy="22" r={bubbleRadius(count)} fill="#17634b" fillOpacity=".85"/><text x={25+index*63} y="50" textAnchor="middle" fontSize="11" fill="#254837">{count}</text></g>)}</svg><span className="helper">{locale==="zh"?"面积 ∝ 已映射记录数":"Area ∝ mapped posts"}</span></div>;
}

export function GeographicCityMap({cities,basemapUrl,selected,onSelect,locale,viewKey="all"}:MapProps) {
  const t=(en:string,zh:string)=>locale==="zh"?zh:en;
  const [camera,setCamera]=useState(()=>fitPointCamera(cityPoints(cities).map(p=>p.point))),[size,setSize]=useState<MapSize>(INITIAL_SIZE);
  const [expanded,setExpanded]=useState(false),[listOpen,setListOpen]=useState(false),[choices,setChoices]=useState<CityPoint[]>([]);
  const [anchorId,setAnchorId]=useState<string|null>(null),[imageFailed,setImageFailed]=useState(false),[expandFailed,setExpandFailed]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null),expandButton=useRef<HTMLButtonElement>(null),closeButton=useRef<HTMLButtonElement>(null),choiceGroup=useRef<HTMLDivElement>(null),internalList=useRef<HTMLDivElement>(null);
  const closeAction=useRef<MapCloseAction>({type:"dismiss"}),dialogTitle=useId(),internalListId=useId(),choicesId=useId();
  const deliberate=useRef(false),lastSize=useRef(INITIAL_SIZE);
  const points=cityPoints(cities),view=cameraView(camera,size),visible=points.filter(({point})=>inMapView(point,view));
  const visiblePosts=visible.every(item=>item.city.aggregate)?visible.reduce((n,item)=>n+item.city.count,0):new Set(visible.flatMap(item=>item.city.jobs.map(job=>job.job_id))).size;
  const selectedPoint=points.find(({city})=>selected===`mapped:${city.reference.id}`);
  const imageAvailable=isLocalMapAsset(basemapUrl)&&!imageFailed;
  const dataKey=cities.map(c=>c.reference.id+":"+(c.aggregate?`${c.aggregate.snapshot_id}:${c.aggregate.membership_hash}:${c.count}`:c.jobs.map(j=>j.job_id).sort().join(","))).sort().join(";");
  useEffect(()=>{deliberate.current=false;setCamera(fitPointCamera(cityPoints(cities).map(p=>p.point)));setChoices([]);setAnchorId(null);},[dataKey,viewKey]); // Locale-only renders do not refit.
  const measure=useCallback((next:MapSize)=>{const before=lastSize.current;if(before.width===next.width&&before.height===next.height)return;lastSize.current=next;setSize(next);setCamera(current=>resizeCamera(current,before,next,deliberate.current));},[]);
  useEffect(()=>{if(choices.length>1)choiceGroup.current?.querySelector("button")?.focus();},[choices]);
  useEffect(()=>{if(listOpen)internalList.current?.querySelector("button")?.focus();},[listOpen]);
  useEffect(()=>{
    if(!expanded)return;
    try{if(!dialog.current?.open)dialog.current?.showModal();closeButton.current?.focus();}
    catch{setExpandFailed(true);setExpanded(false);expandButton.current?.focus();}
  },[expanded]);
  const completeClose=()=>{
    const action=closeAction.current;closeAction.current={type:"dismiss"};
    setExpanded(false);setListOpen(false);setChoices([]);
    requestAnimationFrame(()=>finishMapClose(dialog.current??{open:false},action,{
      select:onSelect,list:()=>document.getElementById("mapped-city-list")?.focus(),expand:()=>expandButton.current?.focus(),
    }));
  };
  const close=(action:MapCloseAction)=>{
    closeAction.current=action;
    if(dialog.current?.open)dialog.current.close();else completeClose();
  };
  const activate=(id:string)=>{
    const selection=`mapped:${id}`;
    if(expanded)close({type:"select",selection});else{setChoices([]);onSelect(selection);}
  };
  const hits=(items:CityPoint[])=>{if(items.length===1)activate(items[0].city.reference.id);else setChoices(items);};
  const navigate=(next:MapCamera)=>{deliberate.current=true;setChoices([]);setCamera(next);};
  const fit=()=>{deliberate.current=false;setChoices([]);setCamera(fitPointCamera(points.map(p=>p.point)));};
  const openCluster=(group:MapCluster)=>{if(group.members.length===1){activate(group.members[0].city.reference.id);return;}if(camera.zoom>=16){setChoices(group.members);return;}navigate(focusPoints(camera,size,group.members.map(p=>p.point)));};
  const show=(item:CityPoint)=>{navigate(centreCamera(camera,item.point));setAnchorId(item.city.reference.id);setListOpen(false);};
  const zoom=(direction:-1|1)=>{
    const anchor=points.find(({city,point})=>city.reference.id===anchorId&&inMapView(point,view))??(selectedPoint&&inMapView(selectedPoint.point,view)?selectedPoint:undefined);
    navigate(zoomCamera(camera,size,direction,anchor?.point));
  };
  const controls=(modal:boolean)=><div className="map-toolbar" role="group" aria-label={t("Map navigation","地图导航")}>
    <div className="map-presets"><button type="button" className="secondary compact" aria-pressed={camera.preset==="world"} onClick={()=>navigate(fitCamera("world"))}>{t("World","世界")}</button></div>
    <div className="map-presets"><button type="button" className="secondary compact map-icon" aria-label={t("Zoom out","缩小")} disabled={camera.zoom===1} onClick={()=>zoom(-1)}>−</button><span className="helper map-zoom" role="status" aria-label={t("Zoom level","缩放级别")}>{Number(camera.zoom.toFixed(1))}×</span><button type="button" className="secondary compact map-icon" aria-label={t("Zoom in","放大")} disabled={camera.zoom===16} onClick={()=>zoom(1)}>+</button></div>
    <button type="button" className="secondary compact" onClick={fit}>{t("Reset view","重置视图")}</button>
    <div className="map-presets">{[{dx:-1,dy:0,symbol:"←",en:"Move left",zh:"向西移动"},{dx:0,dy:-1,symbol:"↑",en:"Move up",zh:"向北移动"},{dx:0,dy:1,symbol:"↓",en:"Move down",zh:"向南移动"},{dx:1,dy:0,symbol:"→",en:"Move right",zh:"向东移动"}].map(item=><button type="button" className="secondary compact map-icon" key={item.en} aria-label={t(item.en,item.zh)} onClick={()=>navigate(panCamera(camera,size,item.dx,item.dy))}>{item.symbol}</button>)}</div>
    {!modal&&<button ref={expandButton} type="button" className="secondary compact" aria-haspopup="dialog" onClick={()=>{setChoices([]);setExpandFailed(false);closeAction.current={type:"dismiss"};setExpanded(true);}}>{t("Expand map","放大地图")}</button>}
  </div>;
  const frame=(modal:boolean)=><div className={"map-frame"+(modal?" map-frame-expanded":"")}>
    <MapSurface points={points} camera={camera} active={modal?expanded:!expanded} basemapUrl={imageAvailable?basemapUrl:null} selected={selected} anchorId={anchorId} locale={locale} hidden={modal&&listOpen} onSize={measure} onAnchor={setAnchorId} onHits={hits} onCluster={openCluster} onCamera={navigate} onImageError={()=>setImageFailed(true)}/>
    {modal&&!imageAvailable&&!listOpen&&<p role="alert" className="map-outline-warning error">{t("The local outline is unavailable. City points and the city list remain available.","本地轮廓暂不可用，仍可使用城市点位和城市列表。")}</p>}
    {selectedPoint&&!inMapView(selectedPoint.point,view)&&!listOpen&&<div className="map-offscreen helper">{label(selectedPoint.city)} · {t("outside this view","不在当前视图内")} <button type="button" className="secondary compact" onClick={()=>show(selectedPoint)}>{t("Show on map","在地图中显示")}</button></div>}
    {modal&&listOpen&&<div className="map-internal-list" ref={internalList} id={internalListId} role="group" aria-label={t("All mapped cities","全部已映射城市")}><div className="source-heading"><h3>{t("All mapped cities","全部已映射城市")} ({points.length})</h3><button type="button" className="secondary compact" onClick={()=>{setListOpen(false);closeButton.current?.focus();}}>{t("Back to map","返回地图")}</button></div>{points.map(item=><div className="map-city-row" key={item.city.reference.id}><strong>{label(item.city)}</strong><button type="button" className="secondary compact" onClick={()=>{show(item);closeButton.current?.focus();}}>{t("Show on map","在地图中显示")}</button><button type="button" className="secondary compact" onClick={()=>activate(item.city.reference.id)}>{t("View jobs","查看职位")}</button></div>)}</div>}
    {choices.length>1&&(modal?expanded&&!listOpen:!expanded)&&<div className="map-choices" ref={choiceGroup} role="group" aria-labelledby={choicesId}><h3 id={choicesId}>{t("Choose a city","选择城市")} ({choices.length})</h3>{choices.map(({city})=><button type="button" className="secondary compact" key={city.reference.id} onClick={()=>activate(city.reference.id)}>{label(city)}</button>)}<button type="button" className="text-link" onClick={()=>{setChoices([]);if(modal)closeButton.current?.focus();else expandButton.current?.focus();}}>{t("Dismiss choices","关闭选择")}</button></div>}
    {modal&&<p className="map-canvas-note helper">{visible.length}/{points.length} · {t("Approximate city references, not workplaces","近似城市参考点，并非工作地址")} · <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noopener noreferrer">Natural Earth</a> · <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames CC BY 4.0</a></p>}
  </div>;
  return <div className="geographic-map">
    {controls(false)}
    {!imageAvailable&&<p role="alert" className="error">{t("The local outline could not be loaded. The mapped city list and original grid remain available.","本地轮廓未能加载，仍可使用已映射城市列表和原有网格。")}</p>}
    {expandFailed&&<p role="alert" className="error">{t("Expanded view could not open. Use the map controls and city list below.","放大视图未能打开，请使用地图按钮和下方城市列表。")}</p>}
    {frame(false)}
    <BubbleLegend locale={locale}/>
    <p className="helper" role="status">{visible.length} / {points.length} {t("mapped cities in viewport","个已映射城市位于当前视口")} · {visiblePosts} {t("unique posts in viewport.","条唯一记录位于当前视口。")}</p>
    <p className="helper">{t("Approximate city references, not workplaces. Cluster numbers count unique posts; centres are display positions.","近似城市参考点，并非工作地址。聚合数字统计唯一发布记录，聚合中心仅为显示位置。")}</p>
    {!points.length&&<p className="helper">{t("No current post has supported coordinates. Use the unmapped group or original grid.","暂无具有坐标依据的当前记录，请使用未映射分类或原有网格。")}</p>}
    <p className="helper map-attribution">{t("Land outline:","陆地轮廓：")} <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noopener noreferrer">Natural Earth · public domain</a> · {t("City reference coordinates:","城市参考坐标：")} <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames · CC BY 4.0</a>. {t("Modified: selected records and projected local outline.","修改：选取记录并投影为本地轮廓。")}</p>
    <details className="comparison-details"><summary>{t("Map help & limitations","地图帮助与限制")}</summary><p className="helper mt-3">{t("Wheel to zoom, drag to move; select a cluster to reveal cities. Use the zoom and arrow buttons or the city list with a keyboard. Reset view fits the current market’s supported points, when available. The 1:110m land outline is an overview; small islands and coastal details may be absent. City references are not geometric centroids or job sites. Geographic distance and commute time are not assessed.","滚轮缩放、拖动移动；选择聚合气泡展开城市。可用键盘操作缩放、方向按钮及城市列表。重置视图适配当前市场中有坐标依据的点位（如有）。1:110m 陆地轮廓仅供概览，可能不显示小岛和海岸细节。城市参考点不是几何质心或工作地址。不评估地理距离或通勤时间。")}</p></details>
    <dialog className="map-dialog" ref={dialog} aria-labelledby={dialogTitle} onCancel={()=>{closeAction.current={type:"dismiss"};}} onClose={completeClose}>
      {expanded&&<><header className="map-dialog-heading"><h2 id={dialogTitle}>{t("Geographic city view","城市地理视图")}</h2><button type="button" className="secondary compact" ref={closeButton} onClick={()=>close({type:"dismiss"})}>{t("Close map","关闭地图")} ×</button></header>{controls(true)}{frame(true)}<footer className="map-dialog-footer"><div className="map-presets"><button type="button" className="secondary compact" aria-expanded={listOpen} aria-controls={internalListId} onClick={()=>{setChoices([]);setListOpen(value=>!value);}}>{t("City list","城市列表")} ({points.length})</button><button type="button" className="secondary compact" onClick={()=>close({type:"list"})}>{t("Close and go to city list","关闭并前往城市列表")}</button></div><BubbleLegend locale={locale}/></footer></>}
    </dialog>
  </div>;
}

