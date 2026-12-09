/**
 * Serves byte ranges of the self-hosted PMTiles basemaps (maps-data/<metro>.pmtiles, OpenStreetMap data via
 * Protomaps, ODbL). Only the three fixed metro files; only single, bounded byte ranges. No job or user data.
 */
import {open,stat} from "node:fs/promises";
import {resolve} from "node:path";
import {METRO_IDS} from "../metro-places";

export const MAX_RANGE_BYTES=4*1024*1024;
export const mapsDataPath=()=>resolve(process.env.CAREERMATCH_MAPS_DATA??"maps-data");
const HEADERS={"Accept-Ranges":"bytes","X-Content-Type-Options":"nosniff","Cache-Control":"private, max-age=86400"};

/** Parses one "bytes=a-b" / "bytes=a-" / "bytes=-n" range against a file size. */
export function parseRange(header:string|null,size:number):{start:number;end:number}|"missing"|"invalid"{
  if(!header)return"missing";
  const m=/^bytes=(\d{0,15})-(\d{0,15})$/.exec(header.trim());
  if(!m||(!m[1]&&!m[2]))return"invalid";
  let start:number,end:number;
  if(!m[1]){const n=Number(m[2]);if(n<=0)return"invalid";start=Math.max(0,size-n);end=size-1;}
  else{start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),size-1):size-1;}
  if(start>end||start>=size)return"invalid";
  if(end-start+1>MAX_RANGE_BYTES)end=start+MAX_RANGE_BYTES-1; // clients re-request the remainder
  return{start,end};
}

export async function serveMapTiles(request:Request,metro:string,directory=mapsDataPath()):Promise<Response>{
  if(!(METRO_IDS as string[]).includes(metro))return new Response("Unknown map",{status:404,headers:HEADERS});
  const file=resolve(directory,`${metro}.pmtiles`);
  let info;try{info=await stat(file);}catch{return new Response("Map data not installed",{status:404,headers:HEADERS});}
  const etag=`"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  const range=parseRange(request.headers.get("range"),info.size);
  if(range==="missing")return new Response("A byte range is required",{status:416,headers:{...HEADERS,"Content-Range":`bytes */${info.size}`,ETag:etag}});
  if(range==="invalid")return new Response("Invalid range",{status:416,headers:{...HEADERS,"Content-Range":`bytes */${info.size}`,ETag:etag}});
  const ifMatch=request.headers.get("if-match");
  if(ifMatch&&ifMatch!==etag)return new Response("Map data changed",{status:412,headers:{...HEADERS,ETag:etag}});
  const length=range.end-range.start+1,buffer=Buffer.alloc(length),handle=await open(file,"r");
  try{await handle.read(buffer,0,length,range.start);}finally{await handle.close();}
  return new Response(buffer,{status:206,headers:{...HEADERS,"Content-Type":"application/octet-stream","Content-Length":String(length),"Content-Range":`bytes ${range.start}-${range.end}/${info.size}`,ETag:etag}});
}
