"use client";
import {useEffect,useId,useRef,useState} from "react";
import {bubbleRadius,isMapActivationKey} from "@/lib/geographic-cities";
import {cameraView,dragCamera,hasDragged,inMapView,isMapTap,panCamera,targetRadius,worldPoint,wheelDelta,wheelFactor,zoomByFactor,zoomCamera,type CityPoint,type MapCamera,type MapPoint,type MapSize} from "@/lib/map-camera";
import {clusterPoints,hitClusters,type MapCluster} from "@/lib/map-clusters";

/** Native wheel listener is scoped to this surface; Ctrl/Meta browser zoom is untouched. */
export function MapSurface({points,camera,active,basemapUrl,selected,anchorId,locale,hidden,onSize,onAnchor,onHits,onCluster,onCamera,onImageError}:{points:CityPoint[];camera:MapCamera;active:boolean;basemapUrl:string|null;selected:string|null;anchorId:string|null;locale:string;hidden:boolean;onSize:(size:MapSize)=>void;onAnchor:(id:string)=>void;onHits:(hits:CityPoint[])=>void;onCluster:(group:MapCluster)=>void;onCamera:(camera:MapCamera)=>void;onImageError:()=>void}) {
  const svg=useRef<SVGSVGElement>(null),tap=useRef<{id:number;point:MapPoint;camera:MapCamera;dragged:boolean}|null>(null);
  const [size,setSize]=useState({width:900,height:520}),[coarse,setCoarse]=useState(false),[measured,setMeasured]=useState(false);
  const titleId=useId(),descriptionId=useId(),view=cameraView(camera,size);
  const latest=useRef({camera,size,onCamera});latest.current={camera,size,onCamera};
  const t=(en:string,zh:string)=>locale==="zh"?zh:en;
  useEffect(()=>{
    if(!active)return;
    const element=svg.current;if(!element)return;
    const measure=()=>{const r=element.getBoundingClientRect();if(r.width>48&&r.height>48){const next={width:r.width,height:r.height};setSize(old=>old.width===next.width&&old.height===next.height?old:next);setMeasured(true);onSize(next);}};
    const media=window.matchMedia("(pointer: coarse)"),pointer=()=>setCoarse(media.matches);
    pointer();media.addEventListener("change",pointer);
    const observer=new ResizeObserver(measure);observer.observe(element);measure();
    return()=>{observer.disconnect();media.removeEventListener("change",pointer);};
  },[active,onSize]);
  useEffect(()=>{
    const element=svg.current;if(!element||!active||hidden)return;
    let frame=0,delta=0,pixel={x:0,y:0};
    const wheel=(event:WheelEvent)=>{
      if(event.ctrlKey||event.metaKey||!event.deltaY)return;
      event.preventDefault();
      const rect=element.getBoundingClientRect();pixel={x:event.clientX-rect.left,y:event.clientY-rect.top};
      delta=Math.max(-120,Math.min(120,delta+wheelDelta(event.deltaY,event.deltaMode)));
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;const current=latest.current;const anchor=worldPoint(pixel,cameraView(current.camera,current.size));current.onCamera(zoomByFactor(current.camera,current.size,wheelFactor(delta),anchor));delta=0;});
    };
    element.addEventListener("wheel",wheel,{passive:false});
    return()=>{element.removeEventListener("wheel",wheel);if(frame)cancelAnimationFrame(frame);};
  },[active,hidden]);
  const groups=clusterPoints(points,view);
  const readout=points.find(({city,point})=>inMapView(point,view)&&(city.reference.id===anchorId||selected===`mapped:${city.reference.id}`));
  return <svg ref={svg} className="city-geographic-svg" style={hidden?{visibility:"hidden"}:undefined} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} role="group" tabIndex={hidden?-1:0} aria-hidden={hidden||undefined} aria-labelledby={titleId} aria-describedby={descriptionId} data-canvas-width={measured?size.width:undefined} data-canvas-height={measured?size.height:undefined}
    onKeyDown={event=>{if(event.ctrlKey||event.metaKey||event.altKey)return;const direction:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};if(direction[event.key]){event.preventDefault();onCamera(panCamera(camera,size,...direction[event.key]));}else if(["+","=","-"].includes(event.key)){event.preventDefault();onCamera(zoomCamera(camera,size,event.key==="-"?-1:1));}}}
    onPointerDown={event=>{if(!event.isPrimary){tap.current=null;return;}if(event.button!==0)return;tap.current={id:event.pointerId,point:{x:event.clientX,y:event.clientY},camera,dragged:false};event.currentTarget.setPointerCapture(event.pointerId);}}
    onPointerMove={event=>{const start=tap.current;if(!start||start.id!==event.pointerId)return;const end={x:event.clientX,y:event.clientY};start.dragged=hasDragged(start.point,end,start.dragged);if(start.dragged)onCamera(dragCamera(start.camera,size,start.point,end));}}
    onPointerCancel={()=>{tap.current=null;}}
    onLostPointerCapture={()=>{tap.current=null;}}
    onPointerUp={event=>{const start=tap.current;tap.current=null;if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);if(!start||start.id!==event.pointerId||start.dragged||!isMapTap(start.point,{x:event.clientX,y:event.clientY}))return;const rect=event.currentTarget.getBoundingClientRect();const hits=hitClusters(groups,view,{x:event.clientX-rect.left,y:event.clientY-rect.top},coarse||event.pointerType==="touch");if(hits.length===1)onCluster(hits[0]);else onHits(hits.flatMap(group=>group.members));}}>
    <title id={titleId}>{t("Public post counts at supported city reference points","有地点依据的城市参考点公开记录数")}</title>
    <desc id={descriptionId}>{t("Scroll to zoom under the pointer; drag to move. Plus/minus and arrow buttons also work. Enter or Space opens a cluster or selects a focused city. Cluster centres are display positions, not workplaces.","滚轮以指针为中心缩放，拖动移动；也可使用加减和方向按钮。回车或空格展开聚合气泡或选择焦点城市。聚合中心只是显示位置，并非工作地址。")}</desc>
    <rect x={view.x} y={view.y} width={view.width} height={view.height} fill="#f3f8fa"/>
    {basemapUrl&&<image href={basemapUrl} x="0" y="0" width="1000" height="500" onError={onImageError} aria-hidden="true"/>}
    {groups.map(group=>{
      const single=group.members.length===1,city=group.members[0].city,point=group.point,chosen=single&&selected===group.id;
      const title=single?`${city.reference.city} (${city.reference.country}) · ${group.count} ${t("mapped posts","条已映射记录")}`:`${group.members.length} ${t("cities","个城市")} · ${group.count} ${t("mapped posts · zoom to explore","条已映射记录 · 放大查看")}`;
      return <g key={group.id} role="button" tabIndex={hidden?-1:0} className={"geo-city-point"+(chosen?" selected":"")+(single?"":" geo-cluster")} aria-pressed={chosen} aria-label={single?`${city.reference.city} (${city.reference.country}): ${group.count} ${t("mapped posts","条已映射记录")}`:title} data-reference-id={single?city.reference.id:undefined} data-cluster-members={single?undefined:group.members.length}
        onFocus={()=>onAnchor(single?city.reference.id:"")} onKeyDown={event=>{if(isMapActivationKey(event.key)){event.preventDefault();event.stopPropagation();onCluster(group);}}}>
        <title>{title}</title>
        <circle cx={point.x} cy={point.y} r={targetRadius(group.count,coarse)*view.unitsPerPixel} fill="transparent"/>
        <circle className="geo-visible-bubble" cx={point.x} cy={point.y} r={bubbleRadius(group.count)*view.unitsPerPixel} strokeWidth={single?1:2} vectorEffect="non-scaling-stroke" fill={chosen?"#9b551a":single?"#17634b":"#235b88"} stroke="white" fillOpacity=".88" data-count={group.count}/>
        <text x={point.x} y={point.y-(bubbleRadius(group.count)<9?bubbleRadius(group.count)+8:0)*view.unitsPerPixel} dominantBaseline="central" textAnchor="middle" fill={bubbleRadius(group.count)<9?"#173c2f":"white"} fontSize={10*view.unitsPerPixel} pointerEvents="none">{group.count}</text>
      </g>;
    })}
    {readout&&<text className="geo-point-label" x={readout.point.x} y={readout.point.y-(bubbleRadius(readout.city.count)+9)*view.unitsPerPixel} textAnchor="middle" fontSize={12*view.unitsPerPixel} pointerEvents="none">{`${readout.city.reference.city} (${readout.city.reference.country}) · ${readout.city.count}`}</text>}
  </svg>;
}
