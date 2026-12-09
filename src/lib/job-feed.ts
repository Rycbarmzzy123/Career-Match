import type { Job } from "./baseline";

export type OnlineJob = Job & {
  updated_at: string | null;
  validated_at: string;
  departments: string[];
  availability: "current" | "stale";
};
export type SourceStatus = {
  token: string; company: string; source_url: string;
  status: "current" | "partial" | "unavailable" | "denied" | "rate_limited";
  http_status: number | null; attempts: number; attempted_at: string;
  fetched_at: string | null; validated_at: string | null; last_success_at: string | null;
  input: number | null; source_total: number | null; valid: number; unique: number; duplicates: number; invalid: number;
  current: number; stale: number; complete: boolean;
  changes: { added: number; changed: number; removed: string[]; removals_confirmed: boolean };
  excluded: { index: number; post_id: number | string | null; reason: string }[];
  warnings: { post_id: number | string; reason: string }[];
  error: string | null; retry_after: string | null; etag: string | null; source_cache_control: string | null;
};
export type JobFeed = {
  feed_version: "eng003.1"; snapshot_id: string; refresh_id: string; checked_at: string;
  source: "greenhouse"; status: "complete" | "partial" | "unavailable";
  scope: "all_public_posts_from_connected_boards";
  coverage_notice: string; cache_policy: string;
  jobs: OnlineJob[]; stale_jobs: OnlineJob[]; boards: SourceStatus[];
  suggestions: { locations: string[]; titles: string[]; departments: string[] };
};
