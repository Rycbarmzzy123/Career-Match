/**
 * One-off Lever / Ashby discovery for Greater Manchester (owner release 2026-11-06, same rules as GH-METRO-DISCOVERY_2026-11-05).
 * - Frozen frame: every `lever` or `ashby` slug in the hashed LastRound AI directory (CC BY 4.0), sorted; hash recorded.
 * - Lever: GET api.lever.co/v0/postings/{site}?mode=json (robots: Allow /, Crawl-delay 1); a 404 is retried once on the
 *   documented EU instance api.eu.lever.co. Ashby: GET api.ashbyhq.com/posting-api/job-board/{name}?includeCompensation=false.
 * - Serial per provider, ≥1100 ms gap, identity encoding, 16 MiB per response, 15 s timeout, no redirects followed.
 * - Global stop: 401/403/429/3xx, 5 consecutive 5xx/network failures, byte or time budget.
 * - Bodies (which always include descriptions) stay in memory and are discarded; only counts, hashes and ≤3 sample ids persist.
 * - Resumable: slugs already in the ledger are never requested again (at-most-once).
 * Usage: tsx scripts/discover-ats-metro.ts lever|ashby [--limit=N]
 */
import {createHash} from "node:crypto";
import {appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {join, resolve} from "node:path";
import {countBoard} from "./discover-gh-metro";

export type Provider = "lever" | "ashby";
const ROOT = resolve(__dirname, "..", "..");
const SEED = join(ROOT, "evidence/data/COVERAGE-005_2026-10-22/seed/publisher.csv");
const SEED_SHA = "e637a04d06561bb3839dbf95a291e5fd11ac26b8f2858dc207939c1b723974a3";
const BASE_OUT = process.env.CAREERMATCH_ATS_DISCOVERY_OUT ?? join(ROOT, "evidence/data/LEVER-ASHBY-METRO-DISCOVERY_2026-11-06");
const UA = "CareerMatch-course-research/1.0 (university course prototype; one-off metadata discovery)";
const GAP_MS = 1100, TIMEOUT_MS = 15000, MAX_BODY = 16 * 1024 * 1024, BYTE_BUDGET = 4096 * 1024 * 1024, TIME_BUDGET_MS = 4 * 3600 * 1000;
const COUNTRY: Record<string, string> = {GB: "United Kingdom", UK: "United Kingdom", US: "United States", IE: "Ireland", DE: "Germany", CA: "Canada", AU: "Australia", IN: "India", FR: "France", NL: "Netherlands", ES: "Spain"};

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export const endpoints = (provider: Provider, slug: string): string[] => provider === "lever"
  ? [`https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`, `https://api.eu.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`]
  : [`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=false`];

/** Turns a provider body into the {jobs:[{id, location:{name}}]} shape counted by countBoard. Exported for tests. */
export function normalize(provider: Provider, body: unknown): {jobs: {id: string; location: {name: string}}[]} | null {
  const withCountry = (text: string, country?: unknown) => {
    const c = typeof country === "string" ? (COUNTRY[country.toUpperCase()] ?? country) : "";
    return c && !text.toLowerCase().includes(c.toLowerCase()) ? `${text}, ${c}` : text;
  };
  if (provider === "lever") {
    if (!Array.isArray(body)) return null;
    return {jobs: body.map(raw => { const p = raw as {id?: string; country?: string; categories?: {location?: string}};
      return {id: String(p.id ?? ""), location: {name: withCountry(String(p.categories?.location ?? ""), p.country)}}; })};
  }
  const jobs = (body as {jobs?: unknown[]})?.jobs; if (!Array.isArray(jobs)) return null;
  return {jobs: jobs.filter(raw => (raw as {isListed?: boolean}).isListed !== false).map(raw => {
    const j = raw as {id?: string; location?: string; address?: {postalAddress?: {addressCountry?: string}}};
    return {id: String(j.id ?? ""), location: {name: withCountry(String(j.location ?? ""), j.address?.postalAddress?.addressCountry)}};
  })};
}

export function frameFor(provider: Provider): string[] {
  const seed = readFileSync(SEED);
  if (createHash("sha256").update(seed).digest("hex") !== SEED_SHA) throw Error("Seed hash mismatch; frame not frozen");
  const seen = new Map<string, string>();
  for (const c of seed.toString("utf8").split(/\r?\n/).slice(1).map(l => l.split(","))) {
    if (c[0] !== provider) continue; const slug = (c[c.length - 2] ?? "").trim();
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/.test(slug) && !seen.has(slug.toLowerCase())) seen.set(slug.toLowerCase(), slug);
  }
  return [...seen.values()].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

async function readCapped(response: Response): Promise<{bytes: number; text: string | null}> {
  const reader = response.body?.getReader(); if (!reader) return {bytes: 0, text: ""};
  const chunks: Uint8Array[] = []; let bytes = 0;
  for (;;) {
    const {done, value} = await reader.read(); if (done) break;
    bytes += value.byteLength; if (bytes > MAX_BODY) { await reader.cancel(); return {bytes, text: null}; }
    chunks.push(value);
  }
  return {bytes, text: Buffer.concat(chunks).toString("utf8")};
}

const empty = {total: 0, gb: 0, manchester: 0, manchester_city: 0, samples: [] as {id: string; location: string}[]};

export async function run(provider: Provider, fetcher: Fetcher = fetch, slugs?: string[], limit = Infinity) {
  const OUT = join(BASE_OUT, provider); mkdirSync(OUT, {recursive: true});
  let frame = slugs;
  if (!frame) { frame = frameFor(provider);
    writeFileSync(join(OUT, "frame.json"), JSON.stringify({provider, seed_sha256: SEED_SHA, count: frame.length, frame_sha256: createHash("sha256").update(frame.join("\n")).digest("hex"), slugs: frame}, null, 1)); }
  const ledgerPath = join(OUT, "ledger.jsonl"), done = new Set<string>();
  if (existsSync(ledgerPath)) for (const line of readFileSync(ledgerPath, "utf8").split("\n").filter(Boolean)) done.add(JSON.parse(line).slug);
  const started = Date.now(); let bytesTotal = 0, consecutive = 0, attempts = 0, stop: string | null = null;
  outer: for (const slug of frame) {
    if (done.has(slug)) continue;
    if (attempts >= limit) { stop = "limit"; break; }
    if (Date.now() - started > TIME_BUDGET_MS) { stop = "time_budget"; break; }
    if (bytesTotal + MAX_BODY > BYTE_BUDGET) { stop = "byte_budget"; break; }
    const t0 = Date.now(); let result: Record<string, unknown> = {slug, status: "not_found", http: 404, host: null, bytes: 0, sha256: null, ...empty};
    for (const [i, url] of endpoints(provider, slug).entries()) {
      if (i > 0) await new Promise(r => setTimeout(r, GAP_MS));
      const host = new URL(url).host;
      try {
        const response = await fetcher(url, {headers: {"User-Agent": UA, "Accept": "application/json", "Accept-Encoding": "identity"}, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS)});
        const http = response.status;
        if ([401, 403, 429].includes(http) || (http >= 300 && http < 400)) { await response.body?.cancel(); stop = `http_${http}`; appendFileSync(ledgerPath, JSON.stringify({slug, host, status: "stopped", http, at: new Date().toISOString(), retry_after: response.headers.get("retry-after")}) + "\n"); break outer; }
        if (http === 404) { await response.body?.cancel(); result = {...result, status: "endpoint_not_found", http, host}; consecutive = 0; continue; }
        if (http >= 500) { await response.body?.cancel(); result = {...result, status: "server_error", http, host}; consecutive++; break; }
        const encoding = response.headers.get("content-encoding");
        if (encoding && encoding !== "identity") { await response.body?.cancel(); stop = "non_identity_encoding"; break outer; }
        const body = await readCapped(response); bytesTotal += body.bytes; consecutive = 0;
        if (body.text === null) { result = {...result, status: "oversize_partial", http, host, bytes: body.bytes}; break; }
        let parsed: unknown = null; try { parsed = JSON.parse(body.text); } catch {}
        const norm = parsed === null ? null : normalize(provider, parsed);
        result = norm ? {...countBoard(slug, norm), status: "complete", http, host, bytes: body.bytes, sha256: createHash("sha256").update(body.text).digest("hex")} : {...result, status: "malformed", http, host, bytes: body.bytes};
        break;
      } catch { result = {...result, status: "network_error", http: null, host}; consecutive++; break; }
    }
    attempts++;
    appendFileSync(ledgerPath, JSON.stringify({...result, ms: Date.now() - t0, at: new Date().toISOString()}) + "\n");
    if (consecutive >= 5) { stop = "five_consecutive_failures"; break; }
    if (attempts % 100 === 0) console.log(JSON.stringify({provider, attempts, bytes: bytesTotal, elapsed_s: Math.round((Date.now() - started) / 1000)}));
    await new Promise(r => setTimeout(r, GAP_MS));
  }
  const rows = readFileSync(ledgerPath, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l) as {slug: string; status: string; host: string | null; total?: number; gb?: number; manchester?: number; manchester_city?: number; bytes?: number});
  const hits = rows.filter(r => (r.manchester ?? 0) > 0).sort((a, b) => (b.manchester ?? 0) - (a.manchester ?? 0));
  const byStatus: Record<string, number> = {}; for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  const summary = {provider, generated_at: new Date().toISOString(), frame_count: frame.length, attempted: rows.length, stop_reason: stop ?? (rows.length >= frame.length ? "frame_complete" : "incomplete"), by_status: byStatus, bytes_total: rows.reduce((n, r) => n + (r.bytes ?? 0), 0), jobs_seen: rows.reduce((n, r) => n + (r.total ?? 0), 0), gb_jobs: rows.reduce((n, r) => n + (r.gb ?? 0), 0), manchester_jobs: hits.reduce((n, r) => n + (r.manchester ?? 0), 0), manchester_city_jobs: hits.reduce((n, r) => n + (r.manchester_city ?? 0), 0), boards_with_manchester: hits.length, top_boards: hits.slice(0, 80).map(r => ({slug: r.slug, host: r.host, manchester: r.manchester, city: r.manchester_city, total: r.total}))};
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify({...summary, top_boards: summary.top_boards.slice(0, 15)}));
  return summary;
}

if (require.main === module) {
  const provider = process.argv[2] as Provider, limitArg = process.argv.find(a => a.startsWith("--limit="));
  if (provider !== "lever" && provider !== "ashby") { console.error("usage: discover-ats-metro.ts lever|ashby [--limit=N]"); process.exitCode = 2; }
  else run(provider, fetch, undefined, limitArg ? Number(limitArg.split("=")[1]) : Infinity).catch(e => { console.error(e.message); process.exitCode = 1; });
}
