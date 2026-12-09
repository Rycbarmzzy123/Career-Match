import {bubbleRadius, MAP_PRESETS, projectReference, type GeographicCity, type MapPreset} from "./geographic-cities";

export const ZOOM_STEPS = [1, 2, 4, 8, 16] as const;
export type MapPoint = {x:number;y:number};
export type MapSize = {width:number;height:number};
export type MapCamera = {preset:MapPreset;cx:number;cy:number;zoom:number;bounds?:MapPoint&MapSize};
export type MapView = MapPoint & MapSize & {unitsPerPixel:number};
export type CityPoint = {city:GeographicCity;point:MapPoint};
const clamp = (n:number,max:number)=>Math.max(0,Math.min(max,n));

export function fitCamera(preset:MapPreset):MapCamera {
  const r=MAP_PRESETS[preset];
  return {preset,cx:r.x+r.width/2,cy:r.y+r.height/2,zoom:1};
}
export function cameraView(camera:MapCamera,size:MapSize):MapView {
  const r=camera.bounds??MAP_PRESETS[camera.preset];
  const width=Math.max(49,size.width),height=Math.max(49,size.height);
  const unitsPerPixel=Math.max(r.width/(width-48),r.height/(height-48))/camera.zoom;
  return {x:camera.cx-width*unitsPerPixel/2,y:camera.cy-height*unitsPerPixel/2,width:width*unitsPerPixel,height:height*unitsPerPixel,unitsPerPixel};
}
export function inMapView(point:MapPoint,view:MapView) {
  return point.x>=view.x&&point.x<=view.x+view.width&&point.y>=view.y&&point.y<=view.y+view.height;
}
export function centreCamera(camera:MapCamera,point:MapPoint):MapCamera {
  return {...camera,cx:clamp(point.x,1000),cy:clamp(point.y,500)};
}
export function panCamera(camera:MapCamera,size:MapSize,dx:number,dy:number):MapCamera {
  const view=cameraView(camera,size);
  return centreCamera(camera,{x:camera.cx+dx*view.width/4,y:camera.cy+dy*view.height/4});
}
/** Preserve a visible anchor's screen position, including across off-centre zooms. */
export function zoomCamera(camera:MapCamera,size:MapSize,direction:-1|1,anchor?:MapPoint):MapCamera {
  const zoom=direction===1?(ZOOM_STEPS.find(step=>step>camera.zoom)??16):([...ZOOM_STEPS].reverse().find(step=>step<camera.zoom)??1);
  if(zoom===camera.zoom)return camera;
  const next={...camera,zoom};
  if(!anchor||!inMapView(anchor,cameraView(camera,size)))return next;
  const ratio=camera.zoom/zoom;
  return centreCamera(next,{x:anchor.x+(camera.cx-anchor.x)*ratio,y:anchor.y+(camera.cy-anchor.y)*ratio});
}

export function fitPointCamera(points:readonly MapPoint[]):MapCamera {
  if(!points.length)return fitCamera("europe"); // Honest empty overview; never a capital marker.
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const width=Math.max(2,(maxX-minX)*1.15),height=Math.max(2,(maxY-minY)*1.15);
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  return{preset:"europe",cx,cy,zoom:1,bounds:{x:cx-width/2,y:cy-height/2,width,height}};
}
export function zoomByFactor(camera:MapCamera,size:MapSize,factor:number,anchor:MapPoint):MapCamera {
  if(!Number.isFinite(factor)||factor<=0)return camera;
  const zoom=Math.max(1,Math.min(16,camera.zoom*factor));
  if(zoom===camera.zoom)return camera;
  const ratio=camera.zoom/zoom;
  return centreCamera({...camera,zoom},{x:anchor.x+(camera.cx-anchor.x)*ratio,y:anchor.y+(camera.cy-anchor.y)*ratio});
}
export function worldPoint(pixel:MapPoint,view:MapView):MapPoint {return{x:view.x+pixel.x*view.unitsPerPixel,y:view.y+pixel.y*view.unitsPerPixel};}
export function wheelDelta(delta:number,mode:number):number {return Math.max(-120,Math.min(120,delta*(mode===1?16:mode===2?600:1)));}
export function wheelFactor(delta:number):number {return Math.exp(-Math.max(-120,Math.min(120,delta))/260);}
export function dragCamera(camera:MapCamera,size:MapSize,start:MapPoint,end:MapPoint):MapCamera {
  const unit=cameraView(camera,size).unitsPerPixel;
  return centreCamera(camera,{x:camera.cx-(end.x-start.x)*unit,y:camera.cy-(end.y-start.y)*unit});
}
export function resizeCamera(camera:MapCamera,before:MapSize,after:MapSize,deliberate:boolean):MapCamera {
  if(!deliberate)return camera; // Fitted bounds automatically adapt through cameraView.
  const unit=cameraView(camera,before).unitsPerPixel,base=cameraView({...camera,zoom:1},after).unitsPerPixel;
  return{...camera,zoom:Math.max(1,Math.min(16,base/unit))};
}
export function focusPoints(camera:MapCamera,size:MapSize,points:readonly MapPoint[]):MapCamera {
  if(!points.length)return camera;
  const fitted=fitPointCamera(points),xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const needed=Math.max((Math.max(...xs)-Math.min(...xs))/Math.max(1,size.width-110),(Math.max(...ys)-Math.min(...ys))/Math.max(1,size.height-110),0.00001);
  const base=cameraView({...camera,zoom:1},size).unitsPerPixel;
  return centreCamera({...camera,zoom:Math.min(16,Math.max(camera.zoom*1.7,base/needed))},{x:fitted.cx,y:fitted.cy});
}
export function cityPoints(cities:readonly GeographicCity[]):CityPoint[] {
  return cities.flatMap(city=>{
    const point=projectReference(city.reference.latitude,city.reference.longitude);
    return point&&bubbleRadius(city.count)>0?[{city,point}]:[];
  });
}
export function screenPoint(point:MapPoint,view:MapView):MapPoint {
  return {x:(point.x-view.x)/view.unitsPerPixel,y:(point.y-view.y)/view.unitsPerPixel};
}
export function targetRadius(count:number,coarse:boolean) {return Math.max(bubbleRadius(count),coarse?22:12);}
/** All hits are returned. Rendering order must never decide an ambiguous activation. */
export function hitCities(points:readonly CityPoint[],view:MapView,pointer:MapPoint,coarse:boolean):CityPoint[] {
  return points.filter(({city,point})=>{
    const p=screenPoint(point,view);
    return inMapView(point,view)&&Math.hypot(p.x-pointer.x,p.y-pointer.y)<=targetRadius(city.count,coarse);
  }).sort((a,b)=>`${a.city.reference.city} ${a.city.reference.country} ${a.city.reference.id}`.localeCompare(`${b.city.reference.city} ${b.city.reference.country} ${b.city.reference.id}`,"en"));
}
export function isMapTap(start:MapPoint,end:MapPoint) {return Math.hypot(start.x-end.x,start.y-end.y)<=8;}
export function hasDragged(start:MapPoint,end:MapPoint,already:boolean) {return already||!isMapTap(start,end);}

export type MapCloseAction = {type:"dismiss"}|{type:"list"}|{type:"select";selection:string};
/** Parent selection focuses outside the modal. Only a completed native close permits it. */
export function finishMapClose(dialog:{open:boolean},action:MapCloseAction,callbacks:{select:(selection:string)=>void;list:()=>void;expand:()=>void}) {
  if(dialog.open)return false;
  if(action.type==="select")callbacks.select(action.selection);
  else if(action.type==="list")callbacks.list();
  else callbacks.expand();
  return true;
}
