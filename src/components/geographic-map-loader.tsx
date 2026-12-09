"use client";

import land from "@/data/maps/ne-land-110m-9e0729ee.svg";
import {GeographicCityMap} from "./geographic-city-map";
import type {GeographicCity} from "@/lib/geographic-cities";

/** Static import is emitted as a content-hashed, same-origin immutable image asset. */
export default function GeographicMapLoader(props:{cities:readonly GeographicCity[];selected:string|null;onSelect:(selection:string)=>void;locale:string;viewKey?:string}) {
  const url=typeof land==="string"?land:land.src;
  return <GeographicCityMap {...props} basemapUrl={url}/>;
}
