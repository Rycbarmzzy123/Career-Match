/** Node-only public-job working set. No candidate data, AI, credentials or arbitrary URLs. */
import { createHash } from "node:crypto";
import { convert } from "html-to-text";
import { z } from "zod";
import config from "../../../config/boards.json";
import type { JobFeed, OnlineJob, SourceStatus } from "../job-feed";

const boardSchema = z.strictObject({ token: z.string().regex(/^[a-z0-9_-]{1,80}$/), company: z.string().min(1).max(160) });
type Board = z.infer<typeof boardSchema>;
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
type Options = { fetcher?: Fetcher; now?: () => number; sleep?: (ms: number) => Promise<void>; timeoutMs?: number };
type Counts = Pick<SourceStatus,"input"|"source_total"|"valid"|"unique"|"duplicates"|"invalid"|"excluded"|"warnings">;
type Store = { jobs: OnlineJob[]; status: SourceStatus; etag: string | null; completeRepresentation: boolean; blocked: boolean; nextAllowed: number; representationCounts: Counts|null };
const applicationHosts = new Set(["boards.greenhouse.io", "job-boards.greenhouse.io", "boards.eu.greenhouse.io", "job-boards.eu.greenhouse.io"]);
const dateValue = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
const textValue = (value: unknown) => typeof value === "string" && value.trim() ? value : null;
const endpoint = (token: string) => `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0,16);

function plainText(html: unknown): string {
  if (typeof html !== "string") return "";
  let decoded = html;
  for (let i=0;i<2;i++) decoded = decoded.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'");
  return convert(decoded, { wordwrap: false, selectors: [{ selector:"a", options:{ignoreHref:true} }, {selector:"img",format:"skip"}, {selector:"script",format:"skip"}, {selector:"style",format:"skip"}] }).trim();
}
function semantic(job: OnlineJob) {
  return { title:job.title, location:job.location, jd:job.jd, source_url:job.source_url, updated_at:job.updated_at, departments:job.departments };
}
function emptyStatus(board: Board): SourceStatus {
  return { token:board.token, company:board.company, source_url:endpoint(board.token), status:"unavailable", http_status:null, attempts:0, attempted_at:"", fetched_at:null, validated_at:null, last_success_at:null,
    input:null, source_total:null, valid:0, unique:0, duplicates:0, invalid:0, current:0, stale:0, complete:false,
    changes:{added:0,changed:0,removed:[],removals_confirmed:false}, excluded:[], warnings:[], error:"Not fetched yet", retry_after:null, etag:null, source_cache_control:null };
}
async function responseJSON(response: Response): Promise<unknown> {
  // A safety failure rejects the board; it never truncates its job list or confirms removals.
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty source response");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const next = await reader.read(); if (next.done) break;
      size += next.value.byteLength;
      if (size > 32_000_000) { await reader.cancel(); throw new Error("Source response exceeds 32 MB working-set safety limit; no records replaced"); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset=0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("Invalid source JSON; no removal reconciliation"); }
}

export function createJobsService(rawBoards: unknown, options: Options = {}) {
  const boards = z.array(boardSchema).min(1).max(25).parse(rawBoards);
  if (new Set(boards.map(b=>b.token)).size !== boards.length) throw new Error("Duplicate configured board token");
  const fetcher = options.fetcher ?? ((url, init) => fetch(url,init));
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? (ms => new Promise(resolve=>setTimeout(resolve,ms)));
  const stores = new Map<string,Store>(boards.map(board=>[board.token,{ jobs:[], status:emptyStatus(board), etag:null, completeRepresentation:false, blocked:false, nextAllowed:0, representationCounts:null }]));
  let pending: Promise<JobFeed> | null = null;

  async function fetchBoard(board: Board, force: boolean) {
    const store = stores.get(board.token)!;
    const stamp = () => new Date(now()).toISOString();
    const status: SourceStatus = { ...store.status, attempted_at:stamp(), http_status:null, attempts:0, complete:false, current:0, stale:store.jobs.length,
      input:null,source_total:null,valid:0,unique:0,duplicates:0,invalid:0,excluded:[],warnings:[],
      changes:{added:0,changed:0,removed:[],removals_confirmed:false} };
    store.status = status;
    const fail = (error: string, kind: SourceStatus["status"]="unavailable") => {
      status.status=kind; status.error=error;
      status.complete=false;status.changes={added:0,changed:0,removed:[],removals_confirmed:false};
      store.jobs=store.jobs.map(j=>({...j, availability:"stale"}));
      status.current=0; status.stale=store.jobs.length;
    };
    if (store.blocked) { fail("Source access denied earlier; further requests stopped until operator review/restart", "denied"); return; }
    if (store.nextAllowed > now()) { status.retry_after=new Date(store.nextAllowed).toISOString(); fail("Source retry cooldown active; no request sent", "rate_limited"); return; }
    try {
      let response: Response | null = null;
      for (let attempt=0;attempt<2;attempt++) {
        status.attempts++;
        const headers: Record<string,string> = { Accept:"application/json", "Cache-Control":"no-cache" };
        if (!force && store.etag && store.completeRepresentation) headers["If-None-Match"]=store.etag;
        try { response = await fetcher(endpoint(board.token), { method:"GET", headers, credentials:"omit", redirect:"manual", cache:"no-store", signal:AbortSignal.timeout(options.timeoutMs ?? 7000) }); }
        catch { if (!attempt) { await sleep(300); continue; } throw new Error("Source network/timeout failure after 2 bounded attempts"); }
        status.http_status=response.status;
        status.source_cache_control=response.headers.get("cache-control");
        if ([401,403].includes(response.status)) { store.blocked=true; fail(`HTTP ${response.status}: access denied; source stopped`,"denied"); return; }
        if (response.status===429 || response.status>=500) {
          const retry = response.headers.get("retry-after");
          const wait = retry ? (/^\d+$/.test(retry) ? Number(retry)*1000 : Math.max(0,Date.parse(retry)-now())) : 1000;
          const delay = Number.isFinite(wait) ? Math.max(300,wait) : 1000;
          store.nextAllowed=now()+delay;
          status.retry_after=new Date(store.nextAllowed).toISOString();
          await response.body?.cancel();
          if (!attempt && delay<=1000) { await sleep(delay); continue; }
          fail(`HTTP ${response.status}: retry limit/cooldown; Retry-After respected`,response.status===429?"rate_limited":"unavailable"); return;
        }
        break;
      }
      if (!response) throw new Error("No source response");
      if (response.status===304) {
        if (!store.etag || !store.completeRepresentation || force) throw new Error("Unexpected 304 without a matching complete representation");
        const validated=stamp();
        Object.assign(status,store.representationCounts);
        store.jobs=store.jobs.map(j=>({...j,availability:"current",validated_at:validated}));
        Object.assign(status,{status:"current",validated_at:validated,last_success_at:validated,error:null,retry_after:null,complete:true,current:store.jobs.length,stale:0});
        status.changes.removals_confirmed=true; store.nextAllowed=0;
        return;
      }
      if (response.status!==200) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}: no complete job response; redirects are not followed`); }
      const raw = await responseJSON(response);
      if (!raw || typeof raw!=="object" || !("jobs" in raw) || !Array.isArray(raw.jobs)) throw new Error("Missing jobs array; no records replaced");
      const sourceTotal = "meta" in raw && raw.meta && typeof raw.meta==="object" && "total" in raw.meta && Number.isInteger(raw.meta.total) ? Number(raw.meta.total) : null;
      status.input=raw.jobs.length; status.source_total=sourceTotal;
      if (sourceTotal!==null && sourceTotal!==raw.jobs.length) throw new Error(`Incomplete source response: meta.total ${sourceTotal} differs from ${raw.jobs.length} rows; no removals`);
      status.valid=0;status.unique=0;status.duplicates=0;status.invalid=0;status.excluded=[];status.warnings=[];
      const fetched=stamp(), parsed = new Map<string,OnlineJob>();let ambiguousDuplicate=false;
      for (let index=0;index<raw.jobs.length;index++) {
        const row = raw.jobs[index];
        let id: number | null = null;
        try {
          if (!row || typeof row!=="object" || !Number.isSafeInteger(row.id) || row.id<=0) throw new Error("Missing/invalid positive public post ID");
          id=row.id;
          let url: URL;
          try { url=new URL(row.absolute_url); } catch { throw new Error("Missing/invalid official application URL"); }
          if (url.protocol!=="https:" || url.username || url.password || url.port || !applicationHosts.has(url.hostname)) throw new Error("Application URL protocol/host not approved; operator review required");
          const title=textValue(row.title), location=textValue(row.location?.name), updated=dateValue(row.updated_at);
          const departments: string[] = Array.isArray(row.departments) ? [...new Set<string>(row.departments.map((d: {name?:unknown})=>textValue(d?.name)).filter((s: string|null):s is string=>s!==null))] : [];
          let jd=""; try { jd=plainText(row.content); } catch { status.warnings.push({post_id:id!,reason:"Description conversion failed; kept with unknown JD"}); }
          for (const [missing, reason] of [[!title,"Title unknown"],[!location,"Raw location unknown"],[!updated,"Source updated_at missing/invalid; not inferred"],[!jd,"Description unknown/empty; post retained"]] as const) if(missing)status.warnings.push({post_id:id!,reason});
          const job: OnlineJob = { job_id:`${board.token}:${id}`, source:"greenhouse", source_url:row.absolute_url, board_token:board.token, post_id:id!, company:board.company,
            title:title??"Title unknown", location, updated_at:updated, departments, fetched_at:fetched, validated_at:fetched, jd, availability:"current" };
          status.valid++;
          if (parsed.has(job.job_id)) { status.duplicates++; if (digest(semantic(parsed.get(job.job_id)!))!==digest(semantic(job))) {ambiguousDuplicate=true;status.warnings.push({post_id:id!,reason:"Duplicate ID with differing content; first record retained, removals not inferred"});} }
          else parsed.set(job.job_id,job);
        } catch(e) { status.invalid++;status.excluded.push({index,post_id:id,reason:e instanceof Error?e.message:"Record validation failed"}); }
      }
      status.unique=parsed.size;
      const old = new Map(store.jobs.map(j=>[j.job_id,j]));
      const complete=status.invalid===0&&!ambiguousDuplicate;
      status.changes.added=[...parsed.keys()].filter(id=>!old.has(id)).length;
      status.changes.changed=[...parsed].filter(([id,job])=>old.has(id) && digest(semantic(old.get(id)!))!==digest(semantic(job))).length;
      status.changes.removals_confirmed=complete;
      status.changes.removed=complete?[...old.keys()].filter(id=>!parsed.has(id)):[];
      const replacement=[...parsed.values(),...(!complete?store.jobs.filter(j=>!parsed.has(j.job_id)).map(j=>({...j,availability:"stale" as const})):[])];
      if (Buffer.byteLength(JSON.stringify(replacement))>32_000_000) throw new Error("Board working set exceeds 32 MB safety budget; previous set retained stale, no removals");
      store.jobs=replacement;
      store.completeRepresentation=complete;store.etag=complete?response.headers.get("etag"):null;
      store.representationCounts=complete?{input:status.input,source_total:status.source_total,valid:status.valid,unique:status.unique,duplicates:status.duplicates,invalid:status.invalid,excluded:status.excluded,warnings:status.warnings}:null;
      Object.assign(status,{status:complete?"current":"partial",complete,fetched_at:fetched,validated_at:fetched,last_success_at:complete?fetched:status.last_success_at,
        current:parsed.size,stale:store.jobs.length-parsed.size,error:complete?null:"Invalid/ambiguous records recorded; unseen previous posts retained stale, removals not inferred",retry_after:null,etag:store.etag});
      store.nextAllowed=0;
    } catch(e) { fail(e instanceof Error?e.message:"Source validation failed"); }
  }
  async function cycle(force: boolean): Promise<JobFeed> {
    let cursor=0;
    await Promise.all(Array.from({length:Math.min(2,boards.length)},async()=>{ while(cursor<boards.length) { const board=boards[cursor++];await fetchBoard(board,force); } }));
    const all=[...stores.values()].flatMap(s=>s.jobs), statuses=[...stores.values()].map(s=>s.status);
    const jobs=all.filter(j=>j.availability==="current").sort((a,b)=>a.job_id.localeCompare(b.job_id,"en"));
    const stale=all.filter(j=>j.availability==="stale").sort((a,b)=>a.job_id.localeCompare(b.job_id,"en"));
    const unique=(values: (string|null)[])=>[...new Set(values.filter((v):v is string=>!!v))].sort((a,b)=>a.localeCompare(b,"en"));
    const feed: JobFeed = { feed_version:"eng003.1",snapshot_id:`gh-${digest(jobs.map(j=>[j.job_id,semantic(j)]))}`,refresh_id:`gh-check-${digest(statuses.map(s=>[s.token,s.attempted_at,s.validated_at,s.http_status]))}`,checked_at:new Date(now()).toISOString(),source:"greenhouse",
      status:statuses.every(s=>s.status==="current")?"complete":jobs.length?"partial":"unavailable",scope:"all_public_posts_from_connected_boards",
      coverage_notice:`All public posts returned by ${boards.length} configured boards; all source locations/roles captured. This is connected-board coverage, not all employers or the entire Greenhouse platform.`,
      cache_policy:"Process-memory application working set only. TTL 0: each normal request revalidates sources (ETag when available); explicit refresh requests new bodies. Concurrent cycles are coalesced. No raw source HTTP-response cache. Failed-source retained records are stale and excluded from current ranking.",
      jobs,stale_jobs:stale,boards:statuses,suggestions:{locations:unique(jobs.map(j=>j.location)),titles:unique(jobs.map(j=>j.title)),departments:unique(jobs.flatMap(j=>j.departments))} };
    return structuredClone(feed);
  }
  return { get(force=false): Promise<JobFeed> {
    if (pending) return pending;
    pending=cycle(force).finally(()=>{pending=null;});return pending;
  } };
}

const globalStore=globalThis as typeof globalThis & { careerMatchJobs?: ReturnType<typeof createJobsService> };
export function jobsService() { return globalStore.careerMatchJobs ??= createJobsService(config.boards); }
