/**
 * AI matching: a multilingual sentence-embedding model (intfloat/multilingual-e5-small, MIT) compares
 * the meaning of your target roles with each job title. Job vectors are computed on the server from
 * public job titles only; your profile is embedded in this browser tab and never leaves it.
 */
export const AI_MODEL = "Xenova/multilingual-e5-small";
export const AI_MODEL_LABEL = "multilingual-e5-small";
export const AI_DIMENSIONS = 384;

/** Gender tags such as "(m/w/d)" carry no role meaning and only add noise to short titles. */
export function cleanTitle(title: string) {
  return title.replace(/\((?:\s*[mwfdxai]\s*[\/|*]\s*){1,3}[mwfdxai]\s*\)|\b[mwf]\s*\/\s*[mwf]\s*\/\s*[dx]\b/gi, " ").replace(/\s+/g, " ").trim();
}
/** Text embedded for a job: the cleaned title plus up to two source department tags. */
export function jobPassage(job: {title: string; departments?: string[] | null}) {
  const tags = (job.departments ?? []).map(d => d.trim()).filter(d => d && d.length <= 60).slice(0, 2);
  return "passage: " + cleanTitle(job.title) + (tags.length ? ` | ${tags.join(", ")}` : "");
}
export const queryText = (text: string) => "query: " + text.trim();

/** Vectors travel as base64-encoded int8 (unit vector × 127). */
export function encodeVector(v: ArrayLike<number>) {
  const bytes = new Int8Array(v.length);
  for (let i = 0; i < v.length; i++) bytes[i] = Math.max(-127, Math.min(127, Math.round(v[i] * 127)));
  let s = ""; const u = new Uint8Array(bytes.buffer);
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s);
}
export function decodeVector(b64: string) {
  const s = atob(b64), out = new Float32Array(s.length);
  for (let i = 0; i < s.length; i++) { const b = s.charCodeAt(i); out[i] = (b > 127 ? b - 256 : b) / 127; }
  return out;
}
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export type AiQuery = {label: string; intent: number; vector: ArrayLike<number>}; // intent −1 = CV background
export type AiSignal = {strength: number; similarity: number; intent: number; label: string};

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
/**
 * e5 similarities sit in a narrow band (≈0.75–0.90), so absolute thresholds are unreliable.
 * Strength is the job's position within this pool for each query: 0 at the 90th percentile (or the
 * absolute `floor`, whichever is higher), 1 only for the closest title in the pool.
 * (A first version saturated at the 99.5th percentile; dozens of loosely related titles then tied
 * with exact matches — see evidence/data/AI-MATCHING-EVAL_2026-11-07.)
 */
export function calibrate(similarities: number[], floor = 0.78) {
  const sorted = [...similarities].sort((a, b) => a - b);
  const lo = Math.max(quantile(sorted, 0.9), floor), hi = Math.max(sorted[sorted.length - 1] ?? 0, lo + 0.01);
  return (s: number) => Math.max(0, Math.min(1, (s - lo) / (hi - lo)));
}
/** Seniority/stage words are scored separately (experience stage); left in, they dominate a short query. */
const STAGE_TERMS = /\b(internships?|intern|praktikum|praktikant(?:in)?|werkstudent(?:in)?|working student|student job|trainee(?:ship)?|graduate|junior|senior|entry[- ]level|thesis|ausbildung|apprenticeship|stage|stagiaire)\b/gi;
export function roleQuery(intention: string) {
  const stripped = intention.replace(STAGE_TERMS, " ").replace(/\s+/g, " ").trim();
  return stripped.length >= 2 ? stripped : intention.trim();
}
/** One signal per job: the strongest calibrated query, weighted like the rule score (intent 1 > 2 > 3 > background). */
export function aiSignals(queries: AiQuery[], jobs: {job_id: string; vector: Float32Array | null}[]) {
  const signals = new Map<string, AiSignal>();
  if (!queries.length) return signals;
  const usable = jobs.filter((j): j is {job_id: string; vector: Float32Array} => !!j.vector);
  const weight = (q: AiQuery) => q.intent < 0 ? 25 / 45 : [1, .85, .7][q.intent] ?? .7;
  for (const q of queries) {
    const sims = usable.map(j => cosine(q.vector, j.vector)), scale = calibrate(sims);
    usable.forEach((j, i) => {
      const strength = scale(sims[i]), prev = signals.get(j.job_id);
      if (!prev || strength * weight(q) > prev.strength * (prev.intent < 0 ? 25 / 45 : [1, .85, .7][prev.intent] ?? .7))
        signals.set(j.job_id, {strength, similarity: Math.round(sims[i] * 1000) / 1000, intent: q.intent, label: q.label});
    });
  }
  return signals;
}
