import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { convert } from "html-to-text";
import { z } from "zod";
import { createAIClient, redactForAI, type AIUsage } from "../src/lib/ai";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env.local");
if (existsSync(envPath)) process.loadEnvFile(envPath);

const boardSchema = z.object({
  boards: z.array(z.object({
    token: z.string().regex(/^[a-z0-9_-]+$/),
    company: z.string().min(1),
  })).min(1),
});

const jobSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  content: z.string().nullish(),
  location: z.object({ name: z.string().nullish() }).nullish(),
  absolute_url: z.string().url(),
  updated_at: z.string().min(1),
});

const seedSchema = z.array(z.object({
  id: z.number().int().negative(),
  board_token: z.string(),
  company: z.string(),
  title: z.string(),
  content: z.string(),
  location: z.object({ name: z.string() }),
  absolute_url: z.string().url(),
  updated_at: z.string(),
  source: z.literal("synthetic_demo_fixture"),
  is_synthetic: z.literal(true),
})).length(20);

type Board = z.infer<typeof boardSchema>["boards"][number];
type GreenhouseJob = z.infer<typeof jobSchema>;
type InputJob = GreenhouseJob & { board_token: string; company: string };
type StoredJob = {
  board_token: string;
  source_job_id: number;
  source: "greenhouse";
  company: string;
  title: string;
  location_raw: string | null;
  location_city: string | null;
  content_text: string;
  apply_url: string;
  category: string | null;
  seniority: string | null;
  skills: string[];
  languages: string[];
  visa_mention: "yes" | "no" | "not_stated";
  salary_min: number | null;
  salary_max: number | null;
  embedding: number[];
  embedding_model: string;
  updated_at: string;
  fetched_at: string;
};

type Summary = {
  fetched: number;
  valid: number;
  invalid: number;
  duplicate: number;
  unchanged: number;
  failed: number;
  stored: number;
  demoProcessed: number;
  city: number;
  salary: number;
  costUsd: number;
  costKnown: boolean;
};

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function retryDelay(response: Response | null, attempt: number): number {
  const retryAfter = response?.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const milliseconds = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(milliseconds) && milliseconds > 0) {
      return Math.min(milliseconds, 60_000);
    }
  }
  return Math.min(1000 * 2 ** attempt + Math.random() * 400, 20_000);
}

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let response: Response | null = null;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });
    } catch {
      if (attempt === 4) throw new Error("network failure after retries");
    }
    if (response && response.status !== 429 && response.status < 500) return response;
    if (attempt === 4) throw new Error(`remote service unavailable (${response?.status ?? "network"})`);
    await sleep(retryDelay(response, attempt));
  }
  throw new Error("remote service unavailable");
}

function plainText(html: string): string {
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      { selector: "script", format: "skip" },
      { selector: "style", format: "skip" },
    ],
  }).replace(/[\t ]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function cityFrom(value: string | null | undefined, aliases: Record<string, string>): string | null {
  if (!value) return null;
  const first = value.split(/[,;|]/, 1)[0]?.trim() ?? "";
  if (!first || /\b(remote|hybrid|anywhere|multiple|various|worldwide|global|all offices)\b/i.test(first)) return null;
  if (/\s(?:or|and|&)\s|\//i.test(first)) return null;
  const city = first.replace(/^(?:city of|greater)\s+/i, "").trim();
  const key = city.toLocaleLowerCase("en");
  if (aliases[key]) return aliases[key];
  if (/^(?:germany|finland|united kingdom|uk|united states|usa|europe|emea)$/i.test(city)) return null;
  return city.length <= 80 ? city : null;
}

function salaryMention(text: string): boolean {
  return /(?:[$€£]|\b(?:USD|EUR|GBP)\b)\s?\d[\d,.]*/i.test(text)
    || /\d[\d,.]*\s?(?:[$€£]|\b(?:USD|EUR|GBP)\b)/i.test(text);
}

function officialApplyUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function addUsage(summary: Summary, usage: AIUsage): void {
  if (usage.costUsd === null) summary.costKnown = false;
  else summary.costUsd += usage.costUsd;
}

async function jsonFile(path: string): Promise<unknown> {
  return JSON.parse(await readFile(join(root, path), "utf8"));
}

async function fetchJobs(boards: Board[], summary: Summary): Promise<InputJob[]> {
  const result: InputJob[] = [];
  const seen = new Set<string>();
  for (const board of boards) {
    const url = `https://boards-api.greenhouse.io/v1/boards/${board.token}/jobs?content=true`;
    try {
      const response = await request(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = z.object({ jobs: z.array(z.unknown()) }).parse(await response.json());
      summary.fetched += payload.jobs.length;
      for (const candidate of payload.jobs) {
        const parsed = jobSchema.safeParse(candidate);
        if (!parsed.success || !officialApplyUrl(parsed.data.absolute_url)
          || Number.isNaN(Date.parse(parsed.data.updated_at))) {
          summary.invalid += 1;
          continue;
        }
        const key = `${board.token}:${parsed.data.id}`;
        if (seen.has(key)) {
          summary.duplicate += 1;
          continue;
        }
        seen.add(key);
        result.push({ ...parsed.data, board_token: board.token, company: board.company });
        summary.valid += 1;
      }
    } catch {
      summary.failed += 1;
      console.error(`Greenhouse board ${board.token}: fetch failed.`);
    }
  }
  return result;
}

function supabaseConfig(): { url: string; key: string; headers: HeadersInit } {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const legacyKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const key = secretKey || legacyKey;
  if (!url || !key || !url.startsWith("https://")) {
    throw new Error("Set SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.");
  }
  return {
    url,
    key,
    headers: {
      apikey: key,
      ...(secretKey ? {} : { Authorization: `Bearer ${key}` }),
      "Content-Type": "application/json",
    },
  };
}

async function existingJobs(db: ReturnType<typeof supabaseConfig>): Promise<Map<string, {
  board_token: string; updated_at: string; embedding_model: string | null;
}>> {
  const rows = new Map<string, { board_token: string; updated_at: string; embedding_model: string | null }>();
  for (let offset = 0; ; offset += 1000) {
    const params = new URLSearchParams({
      select: "source_job_id,board_token,updated_at,embedding_model",
      source: "eq.greenhouse",
      order: "source_job_id.asc,board_token.asc",
      limit: "1000",
      offset: String(offset),
    });
    const response = await request(`${db.url}/rest/v1/jobs?${params}`, { headers: db.headers });
    if (!response.ok) throw new Error(`Supabase read failed (HTTP ${response.status}).`);
    const page = z.array(z.object({
      source_job_id: z.number().int(),
      board_token: z.string(),
      updated_at: z.string(),
      embedding_model: z.string().nullable(),
    })).parse(await response.json());
    for (const row of page) rows.set(`${row.board_token}:${row.source_job_id}`, row);
    if (page.length < 1000) break;
  }
  return rows;
}

async function upsert(db: ReturnType<typeof supabaseConfig>, rows: StoredJob[]): Promise<void> {
  if (!rows.length) return;
  const url = `${db.url}/rest/v1/jobs?on_conflict=board_token,source_job_id`;
  const response = await request(url, {
    method: "POST",
    headers: { ...db.headers, Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows),
  });
  if (!response.ok) throw new Error(`Supabase write failed (HTTP ${response.status}).`);
}

async function countRows(db: ReturnType<typeof supabaseConfig>, extra = ""): Promise<number> {
  const response = await request(`${db.url}/rest/v1/jobs?select=id&source=eq.greenhouse&limit=1${extra}`, {
    headers: { ...db.headers, Prefer: "count=exact" },
  });
  if (!response.ok) throw new Error(`Supabase count failed (HTTP ${response.status}).`);
  const range = response.headers.get("content-range");
  const count = Number(range?.split("/")[1]);
  if (!Number.isInteger(count)) throw new Error("Supabase did not return an exact count.");
  return count;
}

function printSummary(summary: Summary, mode: "seed" | "dry-run" | "live", totals?: {
  all: number; city: number; salary: number;
}): void {
  console.log(`Mode: ${mode}`);
  console.log(`Jobs fetched: ${summary.fetched}`);
  console.log(`Valid unique jobs: ${summary.valid}`);
  console.log(`Invalid / duplicate / unchanged / failed: ${summary.invalid} / ${summary.duplicate} / ${summary.unchanged} / ${summary.failed}`);
  console.log(`Jobs stored this run: ${summary.stored}`);
  if (mode === "seed") console.log(`Synthetic demo jobs processed: ${summary.demoProcessed}`);
  console.log(`Jobs with city${mode === "dry-run" ? " (location estimate)" : ""}: ${totals?.city ?? summary.city}`);
  console.log(`Jobs with salary${mode === "dry-run" ? " (text estimate)" : ""}: ${totals?.salary ?? summary.salary}`);
  if (totals) console.log(`Real Greenhouse jobs stored in Supabase: ${totals.all}`);
  console.log(`Cost (USD): ${summary.costKnown ? `$${summary.costUsd.toFixed(6)}` : "unknown (configure AI token prices)"}`);
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  if ([...args].some((arg) => !["--seed", "--dry-run"].includes(arg))) {
    throw new Error("Usage: pnpm ingest [--dry-run | --seed] [--dry-run]");
  }
  const seed = args.has("--seed");
  const dryRun = args.has("--dry-run");
  const mode = seed ? "seed" : dryRun ? "dry-run" : "live";
  if (mode === "live" && (!process.env.SUPABASE_URL
    || (!process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY)
    || !process.env.AI_API_KEY || !process.env.AI_CHAT_MODEL || !process.env.AI_EMBEDDING_MODEL)) {
    console.error("Live ingestion needs Supabase URL/service key and AI key/chat/embedding models in .env.local.");
    process.exitCode = 1;
    return;
  }
  const summary: Summary = {
    fetched: 0, valid: 0, invalid: 0, duplicate: 0, unchanged: 0,
    failed: 0, stored: 0, demoProcessed: 0, city: 0, salary: 0, costUsd: 0, costKnown: true,
  };
  const aliases = z.record(z.string(), z.string()).parse(await jsonFile("config/city_aliases.json"));
  const inputs: InputJob[] = seed
    ? seedSchema.parse(await jsonFile("data/seed_jobs.json"))
    : await fetchJobs(boardSchema.parse(await jsonFile("config/boards.json")).boards, summary);
  if (seed) summary.fetched = summary.valid = inputs.length;
  if (inputs.length === 0) throw new Error("No valid jobs were fetched; nothing was stored.");

  if (dryRun && !seed) {
    for (const job of inputs) {
      const text = plainText(job.content ?? "");
      if (cityFrom(job.location?.name, aliases)) summary.city += 1;
      if (salaryMention(text)) summary.salary += 1;
    }
    printSummary(summary, mode);
    return;
  }

  const db = seed ? null : supabaseConfig();
  const existing = db ? await existingJobs(db) : new Map<string, {
    board_token: string; updated_at: string; embedding_model: string | null;
  }>();
  const ai = createAIClient({ mock: seed });
  const output: StoredJob[] = [];
  const pending: StoredJob[] = [];
  let consecutiveAIFailures = 0;
  const interval = Number(process.env.AI_REQUEST_INTERVAL_MS ?? "250");
  if (!Number.isFinite(interval) || interval < 0) throw new Error("AI_REQUEST_INTERVAL_MS must be nonnegative.");

  for (const job of inputs) {
    const previous = existing.get(`${job.board_token}:${job.id}`);
    if (previous && new Date(previous.updated_at).getTime() === new Date(job.updated_at).getTime()
      && previous.embedding_model === process.env.AI_EMBEDDING_MODEL) {
      summary.unchanged += 1;
      continue;
    }
    const content = plainText(job.content ?? "");
    const input = redactForAI(`Title: ${job.title}\nLocation: ${job.location?.name ?? "not stated"}\n${content}`);
    try {
      const extracted = await ai.extract(input);
      addUsage(summary, extracted.usage);
      if (!seed && interval) await sleep(interval);
      const embedded = await ai.embed(input);
      addUsage(summary, embedded.usage);
      const city = cityFrom(job.location?.name, aliases)
        ?? cityFrom(extracted.facts.city_normalized, aliases);
      const row: StoredJob = {
        board_token: job.board_token,
        source_job_id: job.id,
        source: "greenhouse",
        company: job.company,
        title: job.title,
        location_raw: job.location?.name ?? null,
        location_city: city,
        content_text: content,
        apply_url: job.absolute_url,
        category: extracted.facts.category,
        seniority: extracted.facts.seniority,
        skills: extracted.facts.skills,
        languages: extracted.facts.languages,
        visa_mention: extracted.facts.visa_mention ?? "not_stated",
        salary_min: extracted.facts.salary_min,
        salary_max: extracted.facts.salary_max,
        embedding: embedded.vector,
        embedding_model: embedded.model,
        updated_at: new Date(job.updated_at).toISOString(),
        fetched_at: new Date().toISOString(),
      };
      if (city) summary.city += 1;
      if (row.salary_min !== null || row.salary_max !== null) summary.salary += 1;
      if (seed) {
        output.push(row);
        summary.demoProcessed += 1;
      } else {
        pending.push(row);
      }
      consecutiveAIFailures = 0;
      if (!seed && interval) await sleep(interval);
    } catch {
      summary.failed += 1;
      consecutiveAIFailures += 1;
      if (consecutiveAIFailures >= 3) {
        throw new Error("AI processing failed for three consecutive jobs.");
      }
      continue;
    }
    if (db && pending.length >= 25) {
      await upsert(db, pending);
      summary.stored += pending.length;
      pending.length = 0;
    }
  }

  if (db && pending.length) {
    await upsert(db, pending);
    summary.stored += pending.length;
  }
  if (seed && !dryRun) {
    await writeFile(join(root, "data/seed_processed.json"), JSON.stringify({
      source: "synthetic_demo_fixture",
      warning: "Offline fixtures only; never write these rows to public.jobs or display their URLs as live applications.",
      jobs: output.map((row) => ({ ...row, source: "synthetic_demo_fixture" })),
    }, null, 2) + "\n");
  }
  const totals = db ? {
    all: await countRows(db),
    city: await countRows(db, "&location_city=not.is.null"),
    salary: await countRows(db, "&or=(salary_min.not.is.null,salary_max.not.is.null)"),
  } : undefined;
  printSummary(summary, mode, totals);
  if (totals && totals.all < 200) {
    console.error("Acceptance check failed: fewer than 200 real Greenhouse jobs are stored.");
    process.exitCode = 1;
  }
  if (summary.failed > 0) process.exitCode = 1;
}

main().catch(() => {
  // Never print exception bodies: remote responses and validation payloads may contain PII.
  console.error("Ingestion failed. Check configuration, service availability and JSON schemas.");
  process.exitCode = 1;
});
