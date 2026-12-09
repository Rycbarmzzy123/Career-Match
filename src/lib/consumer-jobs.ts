import type {Ats,LicensedProvider,PublicJob,PublicMap,PublicMetro,PublicPage,PublicSummary} from "./public-jobs";
export type ConsumerMetro=PublicMetro;
export const CONSUMER_FEED_VERSION="eng019.1" as const;
export type ConsumerSource={source_id:string;company:string;provider:Ats|LicensedProvider;official_url:string|null;status:"current"|"unavailable"|"pending";eligible_posts:number;checked_at:string|null};
export type ConsumerSummary=Omit<PublicSummary,"feed_version"|"boards"|"cache_policy"|"coverage_notice"|"worker_last_tick">&{feed_version:typeof CONSUMER_FEED_VERSION;boards:ConsumerSource[];registered_boards:number;access_revision:string;mode:"local_preview"|"public_noncommercial"|"commercial"};
/** Stable public identities/timestamps remain for dedup, local tracking and provenance; no operational evidence. */
export type ConsumerJob=PublicJob;
export type ConsumerPage=Omit<PublicPage,"jobs">&{jobs:ConsumerJob[]};
export type ConsumerMap=PublicMap;
