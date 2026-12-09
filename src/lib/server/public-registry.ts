import {existsSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {z} from "zod";
import {ATS_PROVIDERS,MAX_REFRESH_SECONDS,PUBLIC_FRESHNESS_SECONDS,type SourceRegistration} from "../public-jobs";
import {validInstance} from "./ats-adapters";

export const MAX_REGISTERED_SOURCES=3000;
export const MAX_INDEX_JOBS=150000;
export const METADATA_FIELDS=["provider","board_token","post_id","internal_job_id_for_prospect_filter","employer_name","title","location_text","official_job_url","source_updated_at","fetched_at","validated_at","source_status","country_evidence","canonical_post_key"];
const slug=z.string().regex(/^[a-z0-9_-]{1,80}$/);
const schema=z.object({source_id:z.string().max(260),ats:z.enum(ATS_PROVIDERS),instance:z.string().min(1).max(150),slug,employer_id:z.string().regex(/^employer:[a-z0-9_-]{1,100}$/),employer_name:z.string().min(1).max(160),official_identity_urls:z.array(z.string().url()).min(1).max(8),identity_checked_at:z.string().min(10),seed_version:z.string().min(1).max(180),seed_license:z.string().min(1).max(200),use_status:z.enum(["private_metadata_allowed","hold"]),allowed_fields:z.array(z.enum(METADATA_FIELDS as [string,...string[]])).max(20),enabled:z.boolean(),policy_evidence:z.string().min(1).max(500),approved_job_hosts:z.array(z.string().regex(/^[a-z0-9.-]{1,150}$/)).max(10),refresh_seconds:z.number().int().min(900).max(MAX_REFRESH_SECONDS,`refresh_seconds must stay below the ${PUBLIC_FRESHNESS_SECONDS}s freshness window`),retention_seconds:z.number().int().min(900).max(86400),identity_method:z.string().max(240).optional(),identity_admission_evidence:z.array(z.string().max(300)).max(8).optional(),location_rules:z.array(z.object({label:z.string().max(500),countries:z.array(z.string().regex(/^[A-Z]{2}$/)).max(28),evidence_urls:z.array(z.string().url()).min(1),checked_at:z.string()})).max(300).optional()});
export function validateRegistry(value:unknown):SourceRegistration[]{
  const rows=z.array(schema).max(MAX_REGISTERED_SOURCES).parse(value) as SourceRegistration[];
  if(new Set(rows.map(s=>s.source_id)).size!==rows.length)throw new Error("Duplicate canonical source registration");
  for(const row of rows){
    if(!validInstance(row.ats,row.instance))throw new Error(`Unapproved ${row.ats} instance for ${row.source_id}`);
    if(row.source_id!==`${row.ats}:${row.instance}:${row.slug}`)throw new Error("Canonical source identity does not match approved endpoint");
  }
  for(const row of rows)if(METADATA_FIELDS.some(field=>!row.allowed_fields.includes(field)))throw new Error("Registry field profile is narrower than this metadata projector; hold source until adapted");
  return rows;
}
export const registryPath=()=>resolve(process.env.CAREERMATCH_SOURCE_REGISTRY??"config/source-registry.json");
/** Non-Greenhouse sources verified by scripts/discover-ats-sources.ts; kept apart so sync-source-registry never overwrites them. */
export const atsRegistryPath=()=>resolve(process.env.CAREERMATCH_ATS_REGISTRY??"config/source-registry-ats.json");
export const oneOffRegistryPath=()=>resolve("config/source-registry-oneoff.json");
export const registryPaths=()=>[registryPath(),atsRegistryPath(),oneOffRegistryPath()];
export const suppressionPath=()=>resolve("config/job-suppressions.json");
export const publicStorePath=()=>resolve(process.env.CAREERMATCH_PUBLIC_STORE??".local-jobs");
const readJson=(path:string)=>JSON.parse(readFileSync(path,"utf8").replace(/^﻿/,""));
export function readRegistry(){
  const extra=existsSync(atsRegistryPath())?readJson(atsRegistryPath()).sources:[];
  const oneoff=existsSync(oneOffRegistryPath())?readJson(oneOffRegistryPath()).sources:[];
  return validateRegistry([...readJson(registryPath()).sources,...extra,...oneoff]);
}
export function readSuppressions():Set<string>{
  const data=readJson(suppressionPath());
  if(!Array.isArray(data.ids)||data.ids.length>20000||data.ids.some((v:unknown)=>typeof v!=="string"||v.length>200))throw new Error("Invalid suppression policy");
  return new Set(data.ids);
}
