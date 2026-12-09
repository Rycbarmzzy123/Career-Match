/**
 * One-off Greenhouse discovery for Greater Manchester (LEG-009 GH-METRO conditions, Human execution release 2026-11-05).
 * - Frozen frame: every Greenhouse slug in the hashed LastRound AI directory (CC BY 4.0), sorted; hash recorded.
 * - GET /v1/boards/{slug}/jobs?content=false only (robots.txt allows /v1/, disallows /embed/). Serial, ≥1100 ms gap.
 * - identity encoding, streamed byte counting, 8 MiB per response, 15 s timeout, no redirects followed.
 * - Global stop: any 401/403/429/3xx, 5 consecutive 5xx/network failures, byte or time budget.
 * - Raw bodies stay in memory. Persisted: per-board counts, ≤3 sample post ids per board (72 h), audit ledger.
 * - Resumable: slugs already in the ledger are never requested again (at-most-once).
 */
import {createHash} from "node:crypto";
import {appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {join, resolve} from "node:path";
import {fold, matchMetroPlaces, metroPlaces} from "../src/lib/metro-places";
import {locationCountries} from "../src/lib/market-geography";

const ROOT = resolve(__dirname, "..", "..");
const SEED = join(ROOT, "evidence/data/COVERAGE-005_2026-10-22/seed/publisher.csv");
const SEED_SHA = "e637a04d06561bb3839dbf95a291e5fd11ac26b8f2858dc207939c1b723974a3";
const OUT = process.env.CAREERMATCH_GH_DISCOVERY_OUT ?? join(ROOT, "evidence/data/GH-METRO-DISCOVERY_2026-11-05");
const UA = "CareerMatch-course-research/1.0 (university course prototype; one-off metadata discovery)";
const GAP_MS = 1100, TIMEOUT_MS = 15000, MAX_BODY = 8 * 1024 * 1024, BYTE_BUDGET = 600 * 1024 * 1024, TIME_BUDGET_MS = 3.5 * 3600 * 1000;
const MANCHESTER_CITY = "2643123";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const GM_NAMES = new RegExp(`(^|[^\\p{L}])(${[...new Set(metroPlaces("manchester").map(p => fold(p.name)).filter(n => n.length >= 3))].sort((a, b) => b.length - a.length).map(escapeRe).join("|")}|mediacity|trafford|tameside)($|[^\\p{L}])`, "u");
const US_STATE = /,\s*(A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b|\b\d{5}(-\d{4})?\b|new hampshire|new jersey|connecticut|vermont|kentucky|tennessee|maryland|iowa|massachusetts|missouri/i;
const dryRun = process.argv.includes("--dry-run"), limitArg = process.argv.find(a => a.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.split("=")[1]) : Infinity;

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
export type BoardResult = {slug: string; status: string; http: number | null; bytes: number; sha256: string | null; total: number; gb: number; manchester: number; manchester_city: number; samples: {id: string; location: string}[]; ms: number};

/** Counts one board's public job list; exported for the synthetic self-test. */
export function countBoard(slug: string, body: unknown): Omit<BoardResult, "status" | "http" | "bytes" | "sha256" | "ms"> {
  const jobs = Array.isArray((body as {jobs?: unknown[]})?.jobs) ? (body as {jobs: unknown[]}).jobs : [];
  let gb = 0, manchester = 0, city = 0, bareHits = 0, bareCity = 0; const samples: {id: string; location: string}[] = [];
  for (const raw of jobs) {
    const job = raw as {id?: number | string; location?: {name?: string}};
    const location = typeof job.location?.name === "string" ? job.location.name.slice(0, 500) : "";
    const folded = fold(location);
    if (/united kingdom|\buk\b|england|scotland|wales|london/.test(folded)) gb++;
    // Cheap pre-filter: only locations naming a Greater Manchester place get the full gazetteer check.
    if (!GM_NAMES.test(folded)) continue;
    // US "Manchester, NJ 08759" / "Manchester, NH": a state code or ZIP is never Greater Manchester.
    if (US_STATE.test(location)) continue;
    const proof = locationCountries(location);
    // Positive rule: a GeoNames Greater Manchester place (ambiguity-guarded) and no other country named.
    const hit = matchMetroPlaces(location, proof.countries.length ? proof.countries : ["GB"]).find(h => h.metro === "manchester");
    if (!hit || (proof.countries.length && !proof.countries.includes("GB"))) continue;
    // "Bare" = the text itself names no UK country word and no UK outward postcode (e.g. M1, SK4).
    const bare = !/united kingdom|\buk\b|\bgb\b|england|great britain|britain/.test(folded) && !/\b(m|sk|ol|bl|wn|wa)\d{1,2}[a-z]?\b/.test(folded);
    manchester++; if (hit.place === MANCHESTER_CITY) city++;
    if (bare) { bareHits++; if (hit.place === MANCHESTER_CITY) bareCity++; }
    if (samples.length < 3) samples.push({id: String(job.id ?? ""), location});
  }
  // A bare "Manchester" with no country counts only for a board that also posts explicit UK jobs.
  if (gb === 0 && bareHits) { manchester -= bareHits; city -= bareCity; if (!manchester) samples.length = 0; }
  return {slug, total: jobs.length, gb, manchester, manchester_city: city, samples};
}

async function readCapped(response: Response): Promise<{bytes: number; text: string | null; partial: boolean}> {
  const reader = response.body?.getReader(); if (!reader) return {bytes: 0, text: "", partial: false};
  const chunks: Uint8Array[] = []; let bytes = 0;
  for (;;) {
    const {done, value} = await reader.read(); if (done) break;
    bytes += value.byteLength; if (bytes > MAX_BODY) { await reader.cancel(); return {bytes, text: null, partial: true}; }
    chunks.push(value);
  }
  return {bytes, text: Buffer.concat(chunks).toString("utf8"), partial: false};
}

export async function run(fetcher: Fetcher = fetch, slugs?: string[]) {
  mkdirSync(OUT, {recursive: true});
  let frame = slugs;
  if (!frame) {
    const seed = readFileSync(SEED);
    if (createHash("sha256").update(seed).digest("hex") !== SEED_SHA) throw Error("Seed hash mismatch; frame not frozen");
    frame = [...new Set(seed.toString("utf8").split(/\r?\n/).slice(1).map(l => l.split(",")).filter(c => c[0] === "greenhouse").map(c => c[c.length - 2].trim().toLowerCase()).filter(s => /^[a-z0-9][a-z0-9_-]{0,80}$/.test(s)))].sort();
    writeFileSync(join(OUT, "frame.json"), JSON.stringify({seed_sha256: SEED_SHA, count: frame.length, frame_sha256: createHash("sha256").update(frame.join("\n")).digest("hex"), slugs: frame}, null, 1));
  }
  const ledgerPath = join(OUT, "ledger.jsonl"), done = new Set<string>();
  if (existsSync(ledgerPath)) for (const line of readFileSync(ledgerPath, "utf8").split("\n").filter(Boolean)) done.add(JSON.parse(line).slug);
  const started = Date.now(); let bytesTotal = 0, consecutive = 0, attempts = 0, stop: string | null = null;
  for (const slug of frame) {
    if (done.has(slug)) continue;
    if (attempts >= limit) { stop = "limit"; break; }
    if (Date.now() - started > TIME_BUDGET_MS) { stop = "time_budget"; break; }
    if (bytesTotal + MAX_BODY + 131072 > BYTE_BUDGET) { stop = "byte_budget"; break; }
    const t0 = Date.now(); let result: BoardResult;
    try {
      const response = await fetcher(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=false`, {headers: {"User-Agent": UA, "Accept": "application/json", "Accept-Encoding": "identity"}, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS)});
      const http = response.status;
      if ([401, 403, 429].includes(http) || (http >= 300 && http < 400)) { await response.body?.cancel(); stop = `http_${http}`; appendFileSync(ledgerPath, JSON.stringify({slug, status: "stopped", http, at: new Date().toISOString(), retry_after: response.headers.get("retry-after")}) + "\n"); break; }
      if (http === 404) { await response.body?.cancel(); result = {slug, status: "endpoint_not_found", http, bytes: 0, sha256: null, total: 0, gb: 0, manchester: 0, manchester_city: 0, samples: [], ms: Date.now() - t0}; consecutive = 0; }
      else if (http >= 500) { await response.body?.cancel(); result = {slug, status: "server_error", http, bytes: 0, sha256: null, total: 0, gb: 0, manchester: 0, manchester_city: 0, samples: [], ms: Date.now() - t0}; consecutive++; }
      else {
        const encoding = response.headers.get("content-encoding");
        if (encoding && encoding !== "identity") { await response.body?.cancel(); stop = "non_identity_encoding"; break; }
        const body = await readCapped(response); bytesTotal += body.bytes;
        if (body.partial || body.text === null) result = {slug, status: "oversize_partial", http, bytes: body.bytes, sha256: null, total: 0, gb: 0, manchester: 0, manchester_city: 0, samples: [], ms: Date.now() - t0};
        else { let parsed: unknown = null; try { parsed = JSON.parse(body.text); } catch {}
          result = parsed ? {...countBoard(slug, parsed), status: "complete", http, bytes: body.bytes, sha256: createHash("sha256").update(body.text).digest("hex"), ms: Date.now() - t0} : {slug, status: "malformed", http, bytes: body.bytes, sha256: null, total: 0, gb: 0, manchester: 0, manchester_city: 0, samples: [], ms: Date.now() - t0}; }
        consecutive = 0;
      }
    } catch (e) { result = {slug, status: "network_error", http: null, bytes: 0, sha256: null, total: 0, gb: 0, manchester: 0, manchester_city: 0, samples: [], ms: Date.now() - t0}; consecutive++; }
    attempts++;
    appendFileSync(ledgerPath, JSON.stringify({...result, at: new Date().toISOString()}) + "\n");
    if (consecutive >= 5) { stop = "five_consecutive_failures"; break; }
    if (attempts % 100 === 0) console.log(JSON.stringify({attempts, bytes: bytesTotal, elapsed_s: Math.round((Date.now() - started) / 1000)}));
    await new Promise(r => setTimeout(r, GAP_MS));
  }
  // Summary from the full ledger (including earlier resumed runs).
  const rows = readFileSync(ledgerPath, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l) as BoardResult & {at: string});
  const hits = rows.filter(r => r.manchester > 0).sort((a, b) => b.manchester - a.manchester);
  const byStatus: Record<string, number> = {}; for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  const summary = {generated_at: new Date().toISOString(), frame_count: frame.length, attempted: rows.length, stop_reason: stop ?? (rows.length >= frame.length ? "frame_complete" : "incomplete"), by_status: byStatus, bytes_this_run: bytesTotal, jobs_seen: rows.reduce((n, r) => n + (r.total || 0), 0), gb_jobs: rows.reduce((n, r) => n + (r.gb || 0), 0), manchester_jobs: hits.reduce((n, r) => n + r.manchester, 0), manchester_city_jobs: hits.reduce((n, r) => n + r.manchester_city, 0), boards_with_manchester: hits.length, top_boards: hits.slice(0, 60).map(r => ({slug: r.slug, manchester: r.manchester, city: r.manchester_city, total: r.total}))};
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify({...summary, top_boards: summary.top_boards.slice(0, 15)}));
  return summary;
}

if (require.main === module && !dryRun) run().catch(e => { console.error(e.message); process.exitCode = 1; });
