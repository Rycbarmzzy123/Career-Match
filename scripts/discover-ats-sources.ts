/**
 * Verifies candidate employer boards on Personio / Recruitee / Teamtailor / Workable and writes
 * config/source-registry-ats.json. One public metadata request per candidate (plus one redirect hop
 * for Teamtailor custom domains), strictly sequential at ~1 request/second. 401/403/429 stop that
 * candidate; nothing is retried or routed around. Only boards with >=1 GB/EU27 post are registered.
 *
 * Usage: tsx scripts/discover-ats-sources.ts [--only=recruitee,workable] [--limit=N]
 */
import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync} from "node:fs";
import {resolve} from "node:path";
import {adapterFor,sourceEndpoint,validInstance} from "../src/lib/server/ats-adapters";
import {projectPublicJob} from "../src/lib/server/public-ingestion";
import {METADATA_FIELDS,atsRegistryPath,registryPath,validateRegistry} from "../src/lib/server/public-registry";
import type {Ats,SourceRegistration} from "../src/lib/public-jobs";

const readJson=(path:string)=>JSON.parse(readFileSync(path,"utf8").replace(/^﻿/,""));
const args=Object.fromEntries(process.argv.slice(2).map(a=>a.replace(/^--/,"").split("=")));
const only=args.only?new Set(String(args.only).split(",")):null;
const limit=args.limit?Number(args.limit):Infinity;
const candidates=readJson("config/ats-candidates.json");
const existing=readJson(registryPath()).sources as SourceRegistration[];
const existingEmployers=new Set(existing.map(s=>s.employer_id));
const previous:SourceRegistration[]=existsSync(atsRegistryPath())?readJson(atsRegistryPath()).sources:[];
const UA="CareerMatch-JobIndex/0.2 (job metadata index; titles, locations and links only)";
const evidenceDir=resolve("../evidence/data/ATS-DISCOVERY_2026-10-22");mkdirSync(evidenceDir,{recursive:true});

const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
let lastRequest=0;
async function politeFetch(url:string){
  const wait=1100-(Date.now()-lastRequest);if(wait>0)await sleep(wait);
  lastRequest=Date.now();
  return fetch(url,{headers:{"User-Agent":UA,Accept:"application/json, application/xml, application/rss+xml;q=0.9, */*;q=0.5"},redirect:"manual",signal:AbortSignal.timeout(15000)});
}
async function boundedBody(r:Response){const t=await r.text();if(t.length>24_000_000)throw new Error("body too large");return t;}
const slugOk=(s:string)=>/^[a-z0-9_-]{1,80}$/.test(s);
const registration=(ats:Ats,instance:string,slug:string,name:string,seed:{version:string;license:string},boardUrl:string):SourceRegistration=>({
  source_id:`${ats}:${instance}:${slug}`,ats,instance,slug,employer_id:`employer:${slug.replace(/_/g,"-").slice(0,100)}`,employer_name:name.slice(0,160)||slug,
  official_identity_urls:[boardUrl],identity_checked_at:new Date().toISOString(),seed_version:seed.version,seed_license:seed.license,
  use_status:"private_metadata_allowed",allowed_fields:METADATA_FIELDS,enabled:true,
  policy_evidence:`evidence/data/ATS-DISCOVERY_2026-10-22/report.json#${ats}:${slug}`,approved_job_hosts:[],refresh_seconds:900,retention_seconds:86400,
  identity_method:"ats_board_self_identified: employer name as published on the provider-hosted public career board",
  identity_admission_evidence:["evidence/data/ATS-DISCOVERY_2026-10-22/report.json"],
});
const companyName=(ats:Ats,body:string,slug:string)=>{
  try{
    if(ats==="workable")return String(JSON.parse(body).name??"");
    if(ats==="recruitee")return String(JSON.parse(body).offers?.[0]?.company_name??"");
    if(ats==="teamtailor")return (body.match(/<channel>[\s\S]*?<title>([\s\S]*?)<\/title>/)?.[1]??"").replace(/<!\[CDATA\[|\]\]>/g,"").replace(/\s*[-–|]\s*Teamtailor\s*$/i,"").trim();
    if(ats==="personio")return (body.match(/<subcompany>([\s\S]*?)<\/subcompany>/)?.[1]??"").replace(/<!\[CDATA\[|\]\]>/g,"").trim();
  }catch{}
  return slug.replace(/[-_]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());
};

type Outcome={ats:Ats;slug:string;instance?:string;http?:number;result:string;posts?:number;in_scope?:number;unknown?:number;outside?:number;name?:string;error?:string};
const report:Outcome[]=[];const kept:SourceRegistration[]=[];
const stamp=new Date().toISOString();

async function probe(ats:Ats,slug:string,seed:{version:string;license:string}){
  const instances=ats==="recruitee"?[`${slug}.recruitee.com`]:ats==="teamtailor"?[`${slug}.teamtailor.com`]:ats==="personio"?[`${slug}.jobs.personio.de`,`${slug}.jobs.personio.com`]:["global"];
  for(let i=0;i<instances.length;i++){
    let instance=instances[i];
    let s=registration(ats,instance,slug,slug,seed,"https://example.invalid/");
    let response=await politeFetch(sourceEndpoint(s));
    // Teamtailor tenants on a custom domain answer with a redirect; follow one hop to a valid public host.
    if(ats==="teamtailor"&&[301,302,307,308].includes(response.status)){
      const location=response.headers.get("location");const target=location?new URL(location,sourceEndpoint(s)):null;
      if(!target||target.protocol!=="https:"||!validInstance("teamtailor",target.hostname)){report.push({ats,slug,instance,http:response.status,result:"redirect_rejected"});return;}
      instance=target.hostname;s=registration(ats,instance,slug,slug,seed,"https://example.invalid/");response=await politeFetch(sourceEndpoint(s));
    }
    if([401,403,429].includes(response.status)){await response.body?.cancel();report.push({ats,slug,instance,http:response.status,result:"access_stopped"});return;}
    if(response.status!==200){await response.body?.cancel();if(i<instances.length-1)continue;report.push({ats,slug,instance,http:response.status,result:"not_available"});return;}
    try{
      const body=await boundedBody(response),parsed=adapterFor(ats).parse(body,s);
      const name=companyName(ats,body,slug);
      const boardUrl=ats==="workable"?`https://apply.workable.com/${slug}/`:ats==="teamtailor"?`https://${instance}/jobs`:`https://${instance}/`;
      s=registration(ats,instance,slug,name,seed,boardUrl);
      const jobs=parsed.items.map(item=>{try{return projectPublicJob(item,s,stamp);}catch{return undefined;}});
      const valid=jobs.filter(j=>j),inScope=valid.filter(j=>j!.country_status==="in_scope").length;
      const outcome:Outcome={ats,slug,instance,http:200,result:"",posts:valid.length,in_scope:inScope,unknown:valid.filter(j=>j!.country_status==="unknown").length,outside:valid.filter(j=>j!.country_status==="out_of_scope").length,name};
      if(existingEmployers.has(s.employer_id)){outcome.result="duplicate_employer";}
      else if(inScope>0){outcome.result="registered";kept.push(s);existingEmployers.add(s.employer_id);}
      else outcome.result=valid.length?"no_gb_eu_posts":"empty_board";
      report.push(outcome);
    }catch(error){report.push({ats,slug,instance,http:200,result:"parse_failed",error:error instanceof Error?error.message:"parse failed"});}
    return;
  }
}

async function main(){
  for(const ats of ["recruitee","workable","teamtailor","personio"] as Ats[]){
    if(only&&!only.has(ats))continue;
    const group=candidates[ats];const seed={version:String(group.provenance).slice(0,180),license:String(group.license).slice(0,200)};
    const slugs=[...new Set<string>(group.slugs.map((s:string)=>s.toLowerCase()))].filter(slugOk).slice(0,limit);
    console.log(JSON.stringify({event:"start",ats,candidates:slugs.length}));
    for(const slug of slugs){
      try{await probe(ats,slug,seed);}catch(error){report.push({ats,slug,result:"network_error",error:error instanceof Error?error.message:"network"});}
      const last=report.at(-1)!;if(last.result==="registered")console.log(JSON.stringify({ats,slug,name:last.name,in_scope:last.in_scope}));
    }
  }
  // Keep previously verified sources for providers not re-probed in this run.
  const merged=[...previous.filter(p=>only&&!only.has(p.ats)),...kept];
  validateRegistry([...existing,...merged]);
  const tmp=atsRegistryPath()+".tmp";
  writeFileSync(tmp,JSON.stringify({version:1,generated_at:new Date().toISOString(),private_engineering_only:true,generator:"scripts/discover-ats-sources.ts",candidates:"config/ats-candidates.json",seed_attribution:"Recruitee candidates: moonie0201/ats-directory (CC0-1.0) @055911218e6e359ef8600f2cd875932dfdfbd90b. Other candidates: public web search of provider-hosted career boards. Each source verified with one public metadata request; job content is not licensed by the directory.",sources:merged},null,2)+"\n");
  renameSync(tmp,atsRegistryPath());
  const summary:Record<string,Record<string,number>>={};for(const r of report){summary[r.ats]??={};summary[r.ats][r.result]=(summary[r.ats][r.result]??0)+1;}
  const totals=Object.fromEntries(Object.keys(summary).map(ats=>[ats,{registered:kept.filter(k=>k.ats===ats).length,in_scope_posts:report.filter(r=>r.ats===ats&&r.result==="registered").reduce((n,r)=>n+(r.in_scope??0),0)}]));
  writeFileSync(resolve(evidenceDir,"report.json"),JSON.stringify({run_at:stamp,finished_at:new Date().toISOString(),requests_spacing_ms:1100,user_agent:UA,summary,totals,outcomes:report},null,2)+"\n");
  console.log(JSON.stringify({event:"done",summary,totals,registry:atsRegistryPath()}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
