/**
 * Offline comparison of the rules-only ranking with rules + AI on the real current job pool,
 * using the five fictional CVs. Produces a blind labelling sheet (method hidden, order shuffled)
 * and, once a human has labelled it, Precision@10 and nDCG@10 per method.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/eval-matching.ts            -> runs + labelling sheet
 *   node node_modules/tsx/dist/cli.mjs scripts/eval-matching.ts --score    -> metrics from labels.csv
 *
 * Target roles in the "stated role" condition are assumptions chosen per CV major; they are not CV facts.
 */
import {readFileSync, writeFileSync, mkdirSync, existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {join, resolve} from "node:path";
import {pipeline, env} from "@huggingface/transformers";
import {extractProfile, normalizeProfile, rankJobs, type Profile, type Job} from "../src/lib/baseline";
import {AI_MODEL, aiSignals, decodeVector} from "../src/lib/ai-match";
import {profileQueryTexts} from "../src/lib/ai-client";
import {licensedIndex} from "../src/lib/server/licensed-index";
import {readVectors, vectorFor} from "../src/lib/server/job-vectors";

// Works in the project (../evidence, ../data) and in the course package (../ai-workflow, ../synthetic-cvs).
const first = (...dirs: string[]) => dirs.map(d => resolve(d)).find(d => existsSync(d)) ?? resolve(dirs[0]);
const OUT = process.env.CAREERMATCH_EVAL_OUT ?? (existsSync(resolve("../evidence")) ? resolve("../evidence/data/AI-MATCHING-EVAL_2026-11-07") : resolve("../ai-workflow/ai-matching-eval"));
const CV_DIR = first("../data/synthetic/cvs/RES-002_2026-10-17", "../synthetic-cvs");
const CASES = [
  {cv: "John Constantine", role: "financial reporting analyst"},
  {cv: "Clement Alaric", role: "data engineer"},
  {cv: "Mariam Ahdar El Judar", role: "supply chain analyst"},
  {cv: "Joshua Issak", role: "business analyst"},
  {cv: "Tianyi Zhong", role: "sustainability internship"},
];
const K = 10;
type Row = {case_id: string; method: "rules" | "rules_ai"; rank: number; job_id: string; title: string; company: string; location: string; url: string; score: number; ai_reason: boolean};

function profileFor(cv: string, role: string | null): Profile {
  const p = extractProfile(readFileSync(join(CV_DIR, cv + ".txt"), "utf8"));
  p.confirmed_by_user = true;
  if (role) p.preferences.intentions = [role, "", ""];
  return normalizeProfile(p);
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

async function run() {
  env.allowRemoteModels = false; env.localModelPath = resolve("public/models") + "/";
  const extractor = await pipeline("feature-extraction", AI_MODEL, {dtype: "q8"});
  const index = await licensedIndex(), vectors = readVectors();
  const pool = index.jobs.map(j => ({job: j as unknown as Job, vector: (() => { const v = vectorFor(j, vectors); return v ? decodeVector(v) : null; })()}));
  const rows: Row[] = [], cases: Record<string, unknown>[] = [];
  for (const c of CASES) for (const role of [null, c.role]) {
    const case_id = `${c.cv.split(" ")[0].toLowerCase()}-${role ? "role" : "cv"}`, profile = profileFor(c.cv, role);
    const texts = profileQueryTexts(profile);
    const embedded = texts.length ? (await extractor(texts.map(t => t.text), {pooling: "mean", normalize: true})).tolist() as number[][] : [];
    const signals = aiSignals(texts.map((t, i) => ({label: t.label, intent: t.intent, vector: embedded[i]})), pool.map(p => ({job_id: p.job.job_id, vector: p.vector})));
    const jobs = pool.map(p => p.job);
    for (const [method, ranked] of [["rules", rankJobs(profile, jobs)], ["rules_ai", rankJobs(profile, jobs, signals)]] as const) {
      ranked.filter(m => !m.known_conflicts.length).slice(0, K).forEach((m, i) => rows.push({case_id, method, rank: i + 1, job_id: m.job.job_id, title: m.job.title, company: m.job.company, location: m.job.location ?? "", url: m.job.source_url, score: m.score, ai_reason: !!m.fit?.reasons.some(r => r.ai && r.kind === "match")}));
    }
    const top = (method: string) => rows.filter(r => r.case_id === case_id && r.method === method).map(r => r.job_id);
    const overlap = top("rules").filter(id => top("rules_ai").includes(id)).length;
    cases.push({case_id, cv: c.cv, target_role: role ?? "(none: CV background)", ai_query: texts.map(t => t.text), overlap_at_10: overlap, rules_ai_top10_lifted_by_ai: rows.filter(r => r.case_id === case_id && r.method === "rules_ai" && r.ai_reason).length});
  }
  mkdirSync(OUT, {recursive: true});
  writeFileSync(join(OUT, "runs.json"), JSON.stringify({generated_at: new Date().toISOString(), snapshot_id: index.version, pool: pool.length, with_vectors: pool.filter(p => p.vector).length, model: AI_MODEL, k: K, cases, rows}, null, 2));
  // Blind sheet: one line per distinct (case, job); method hidden; order shuffled deterministically.
  const items = [...new Map(rows.map(r => [r.case_id + "|" + r.job_id, r])).values()].sort((a, b) => a.case_id.localeCompare(b.case_id) || hash(a.job_id).localeCompare(hash(b.job_id)));
  const target = (id: string) => (cases.find(c => c.case_id === id)!.target_role as string);
  const csv = ["case_id,cv,target_role,job_id,title,company,location,url,relevance_0_1_2"].concat(items.map(r => [r.case_id, CASES.find(c => r.case_id.startsWith(c.cv.split(" ")[0].toLowerCase()))!.cv, target(r.case_id), r.job_id, r.title, r.company, r.location, r.url, ""].map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")));
  if (!existsSync(join(OUT, "labels.csv"))) writeFileSync(join(OUT, "labels.csv"), "﻿" + csv.join("\n"));
  console.log(JSON.stringify(cases, null, 1));
}

function score() {
  const runs = JSON.parse(readFileSync(join(OUT, "runs.json"), "utf8")) as {rows: Row[]; cases: {case_id: string}[]};
  const lines = readFileSync(join(OUT, "labels.csv"), "utf8").replace(/^﻿/, "").trim().split(/\r?\n/).slice(1);
  const parse = (l: string) => [...l.matchAll(/"((?:[^"]|"")*)"|([^,]+)|(?<=,)(?=,|$)/g)].map(m => (m[1] ?? m[2] ?? "").replace(/""/g, '"'));
  const label = new Map(lines.map(parse).filter(f => f[8] !== "").map(f => [f[0] + "|" + f[3], Number(f[8])]));
  const out: Record<string, {p10: number; ndcg10: number; labelled: number}[]> = {rules: [], rules_ai: []};
  for (const c of runs.cases) for (const method of ["rules", "rules_ai"] as const) {
    const rel = runs.rows.filter(r => r.case_id === c.case_id && r.method === method).sort((a, b) => a.rank - b.rank).map(r => label.get(c.case_id + "|" + r.job_id));
    if (rel.some(v => v === undefined)) continue;
    const g = rel as number[], dcg = g.reduce((s, v, i) => s + (2 ** v - 1) / Math.log2(i + 2), 0);
    const ideal = [...new Map(runs.rows.filter(r => r.case_id === c.case_id).map(r => [r.job_id, label.get(c.case_id + "|" + r.job_id) ?? 0])).values()].sort((a, b) => b - a).slice(0, K).reduce((s, v, i) => s + (2 ** v - 1) / Math.log2(i + 2), 0);
    out[method].push({p10: g.filter(v => v >= 1).length / K, ndcg10: ideal ? dcg / ideal : 0, labelled: g.length});
  }
  const mean = (a: number[]) => a.length ? Math.round(1000 * a.reduce((s, v) => s + v, 0) / a.length) / 1000 : null;
  const summary = Object.fromEntries(Object.entries(out).map(([m, v]) => [m, {cases_fully_labelled: v.length, precision_at_10: mean(v.map(x => x.p10)), ndcg_at_10: mean(v.map(x => x.ndcg10))}]));
  writeFileSync(join(OUT, "metrics.json"), JSON.stringify({scored_at: new Date().toISOString(), relevance_scale: "0 not relevant, 1 partly, 2 relevant (human judgement)", summary}, null, 2));
  console.log(JSON.stringify(summary, null, 1));
}

if (process.argv.includes("--score")) score(); else run().catch(e => { console.error(e); process.exitCode = 1; });
