import {serveMapTiles} from "@/lib/server/map-tiles";

export const runtime="nodejs";
export const dynamic="force-dynamic";
/** Self-hosted basemap byte ranges only (OpenStreetMap data, ODbL). No job, CV or visitor data. */
export async function GET(request:Request,{params}:{params:Promise<{metro:string}>}){
  const {metro}=await params;
  return serveMapTiles(request,metro);
}
