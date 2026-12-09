/**
 * Computes AI title vectors for every job in the current index (public job titles only, no candidate data)
 * with the self-hosted model in public/models/. Only titles not yet in the cache are embedded.
 * Run once:  node node_modules/tsx/dist/cli.mjs scripts/embed-jobs.ts
 * The background worker also calls embedJobs() after each refresh round.
 */
import {resolve} from "node:path";
import {pipeline, env, type FeatureExtractionPipeline} from "@huggingface/transformers";
import {AI_MODEL, encodeVector, jobPassage} from "../src/lib/ai-match";
import {passageKey, readVectors, writeVectors} from "../src/lib/server/job-vectors";
import {licensedIndex} from "../src/lib/server/licensed-index";

let extractor: FeatureExtractionPipeline | undefined;
export async function embedJobs() {
  const started = Date.now(), index = await licensedIndex(), old = readVectors();
  const wanted = new Map<string, string>();
  for (const job of index.jobs) { const text = jobPassage(job); wanted.set(passageKey(text), text); }
  const next = new Map<string, string>(), missing: [string, string][] = [];
  for (const [key, text] of wanted) { const v = old.get(key); if (v) next.set(key, v); else missing.push([key, text]); }
  if (missing.length || next.size !== old.size) {
    if (missing.length) {
      env.allowRemoteModels = false; env.localModelPath = resolve("public/models") + "/";
      extractor ??= await pipeline("feature-extraction", AI_MODEL, {dtype: "q8"});
      for (let i = 0; i < missing.length; i += 64) {
        const batch = missing.slice(i, i + 64);
        const out = (await extractor(batch.map(b => b[1]), {pooling: "mean", normalize: true})).tolist() as number[][];
        batch.forEach(([key], n) => next.set(key, encodeVector(out[n])));
      }
    }
    await writeVectors(next);
  }
  return {event: "job_vectors_updated", jobs: index.jobs.length, distinct_texts: wanted.size, computed: missing.length, removed: old.size - (next.size - missing.length), ms: Date.now() - started};
}

if (/embed-jobs\.ts$/.test(process.argv[1] ?? "")) embedJobs().then(r => console.log(JSON.stringify(r)), e => { console.error(e); process.exitCode = 1; });
