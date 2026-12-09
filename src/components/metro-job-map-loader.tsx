"use client";
import dynamic from "next/dynamic";
import type {ConsumerSummary} from "@/lib/consumer-jobs";

/** The WebGL map runs in the browser only; the server renders a lightweight placeholder. */
const MetroJobMap=dynamic(()=>import("./metro-job-map"),{ssr:false,loading:()=> <section className="panel metro-map-panel"><p className="helper" role="status">Loading map… / 正在加载地图…</p></section>});
export function MetroJobMapLoader(props:{feed:ConsumerSummary;locale:string}){return <MetroJobMap {...props}/>;}
