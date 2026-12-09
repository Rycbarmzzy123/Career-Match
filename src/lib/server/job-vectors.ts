/**
 * Cache of AI title vectors, keyed by model + job text so an unchanged title is never embedded twice.
 * Holds vectors of public job titles only; no candidate data is ever stored or embedded here.
 * Written by scripts/embed-jobs.ts (background worker), read by the job index when serving the match pool.
 */
import {readFileSync, statSync} from "node:fs";
import {mkdir, rename, unlink, writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {licensedStore} from "./licensed-store";
import {AI_MODEL, jobPassage} from "../ai-match";

export type VectorCache = {version: 1; model: string; updated_at: string; entries: Record<string, string>};
export const vectorFile = (dir = licensedStore()) => join(dir, "job-vectors.json");
export const passageKey = (text: string) => createHash("sha256").update(AI_MODEL + "\n" + text).digest("hex").slice(0, 24);

let cached: {file: string; mtime: number; size: number; entries: Map<string, string>} | undefined;
export function readVectors(dir = licensedStore()): Map<string, string> {
  const file = vectorFile(dir);
  try {
    const s = statSync(file);
    if (cached && cached.file === file && cached.mtime === s.mtimeMs && cached.size === s.size) return cached.entries;
    const data = JSON.parse(readFileSync(file, "utf8")) as VectorCache;
    const entries = data.version === 1 && data.model === AI_MODEL && data.entries ? new Map(Object.entries(data.entries)) : new Map<string, string>();
    cached = {file, mtime: s.mtimeMs, size: s.size, entries};
    return entries;
  } catch { return new Map(); }
}
export const vectorFor = (job: {title: string; departments?: string[] | null}, entries: Map<string, string>) => entries.get(passageKey(jobPassage(job))) ?? null;

export async function writeVectors(entries: Map<string, string>, dir = licensedStore()) {
  await mkdir(dir, {recursive: true});
  const file = vectorFile(dir), tmp = file + "." + process.pid + ".tmp";
  const data: VectorCache = {version: 1, model: AI_MODEL, updated_at: new Date().toISOString(), entries: Object.fromEntries(entries)};
  try { await writeFile(tmp, JSON.stringify(data), "utf8"); await rename(tmp, file); } finally { await unlink(tmp).catch(() => {}); }
}
