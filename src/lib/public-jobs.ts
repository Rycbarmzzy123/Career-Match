import type {OnlineJob,SourceStatus} from "./job-feed";
import type {GeographicCity} from "./geographic-cities";

export const PUBLIC_FEED_VERSION="eng018.1" as const;
/** LEG008 index freshness; separate from 15min source refresh cadence and source HTTP cache headers. */
export const PUBLIC_FRESHNESS_SECONDS=1800;
/** A source must be re-validated well inside the freshness window, or its posts silently expire. */
export const MAX_REFRESH_SECONDS=PUBLIC_FRESHNESS_SECONDS-300;
export const INDEX_METHOD="metadata-baseline-eng018.1";
export const ATS_PROVIDERS=["greenhouse","personio","recruitee","teamtailor","workable","official_html"] as const;
export type Ats=typeof ATS_PROVIDERS[number];
export type LicensedProvider="himalayas"|"arbeitnow"|"jooble"|"reed"|"adzuna"|"greenhouse"|"lever"|"ashby";
export type PublicFeedProvider=LicensedProvider|Extract<Ats,'official_html'>;
export type OfficialJobFacts={job_category?:string;contract_type?:string|null;street?:string|null;posting_id?:string|null;entry_level?:string|null;employment_area?:string|null;postal_code?:string;raw_admin1?:string;admin1_conflict?:boolean;city_evidence_url?:string};
export type WorkMode="onsite"|"hybrid"|"non_remote"|"remote"|"unknown";
export const ATS_LABELS:Record<Ats|LicensedProvider,string>={greenhouse:"Greenhouse",personio:"Personio",recruitee:"Recruitee",teamtailor:"Teamtailor",workable:"Workable",official_html:"Official careers page",himalayas:"Himalayas",arbeitnow:"Arbeitnow",jooble:"Jooble",reed:"Reed",adzuna:"Adzuna",lever:"Lever",ashby:"Ashby"};
/** Human-facing careers page for a canonical source id "<ats>:<instance>:<slug>". Client-safe. */
export function boardPageUrl(sourceId:string):string|null{
  const [ats,instance,...rest]=sourceId.split(":"),slug=rest.join(":");
  if(!slug||!/^[a-z0-9_-]{1,80}$/.test(slug))return null;
  if(ats==="greenhouse")return`https://job-boards.greenhouse.io/${slug}`;
  if(ats==="workable")return`https://apply.workable.com/${slug}/`;
  if(ats==="official_html")return instance==="scout24"&&slug==="career-jobs"?"https://www.scout24.com/en/career/jobs":null;
  if(!/^(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(instance??""))return null;
  if(ats==="teamtailor")return`https://${instance}/jobs`;
  if(ats==="recruitee"||ats==="personio")return`https://${instance}/`;
  return null;
}
export const providerOf=(sourceId:string):Ats|null=>(ATS_PROVIDERS as readonly string[]).includes(sourceId.split(":")[0])?sourceId.split(":")[0] as Ats:null;
export type SourceRegistration={
  /** "<ats>:<instance>:<slug>"; instance is "global" or the tenant host (e.g. acme.recruitee.com). */
  source_id:string;ats:Ats;instance:string;slug:string;employer_id:string;employer_name:string;
  official_identity_urls:string[];identity_checked_at:string;seed_version:string;seed_license:string;
  use_status:"private_metadata_allowed"|"hold";allowed_fields:string[];enabled:boolean;policy_evidence:string;
  approved_job_hosts:string[];refresh_seconds:number;retention_seconds:number;
  location_rules?:{label:string;countries:string[];evidence_urls:string[];checked_at:string}[];
  identity_method?:string;identity_admission_evidence?:string[];
};
export type PublicJob=OnlineJob&OfficialJobFacts&{source_id:string;employer_id:string;countries:string[];country_status:"in_scope"|"unknown"|"out_of_scope";mapped_city_id:string|null;city_label:string|null;location_kind:"city"|"multi"|"remote"|"unknown";feature_status:"metadata_only";actual_hiring_entity?:string|null;issuer_name?:string;work_mode?:WorkMode;expires_at?:string|null;source_credit_url?:string;source_credit_name?:string;ai_vector?:string|null;provenance?:{provider:LicensedProvider;post_id:string;credit_url:string}[]};
export type PublicSourceStatus=SourceStatus&{source_id:string;employer_id:string;registered:boolean;nonprospect:number;prospect:number;in_scope:number;unknown_country:number;outside:number;feature_coverage:number;next_allowed_at:string|null;blocked:boolean};
export type PublicSnapshot={version:1;snapshot_id:string;checked_at:string;policy_version:string;ttl_seconds:number;retention_seconds:number;sources:PublicSourceStatus[];jobs:PublicJob[];suppressed_ids:string[]};
export type PublicSummary={feed_version:typeof PUBLIC_FEED_VERSION;snapshot_id:string;checked_at:string;expires_at:string;status:"complete"|"partial"|"expired";total:number;unknown:number;outside:number;stale:number;employers:number;registered_employers:number;metadata_only:number;feature_coverage:number;jd_coverage:number;boards:PublicSourceStatus[];cache_policy:string;coverage_notice:string;worker_last_tick:string|null;suggestions:{locations:string[]}};
export type PublicPage={snapshot_id:string;total:number;offset:number;limit:number;jobs:PublicJob[];next_offset:number|null;pool:"verified_current_GB_EU27"|"country_unknown"};
/** One invited-test metro: per-place counts for points, plus region-wide posts without a point. */
export type PublicMetroPlace={id:string;name:string;lat:number;lon:number;count:number;employers:number};
export type PublicMetro={snapshot_id:string;metro:string;country:string;bounds:[number,number,number,number];total:number;area:number;places:PublicMetroPlace[];metro_counts:Record<string,number>;places_version:string;attribution:string};
export type PublicMap={snapshot_id:string;country:string;eligible:number;mapped:number;unmapped:number;unknown:number;outside:number;country_counts:Record<string,number>;cities:GeographicCity[];city_groups:{name:string;count:number}[];buckets:{multi:number;remote:number;unknown:number};registry_version:string;missing_location:number;unparsed_with_location:number};
