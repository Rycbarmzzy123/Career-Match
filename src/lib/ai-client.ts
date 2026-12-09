/** Browser side of AI matching: a same-origin module worker embeds the profile text locally. */
import type {Profile} from "./baseline";
import {queryText, roleQuery, type AiQuery} from "./ai-match";

let worker: Worker | null = null, seq = 0;
const pending = new Map<number, {resolve: (v: number[][]) => void; reject: (e: Error) => void}>();
function getWorker() {
  if (worker) return worker;
  worker = new Worker("/ai/embed-worker.mjs", {type: "module"});
  worker.onmessage = ({data}) => {
    const p = pending.get(data?.id); if (!p) return; pending.delete(data.id);
    if (data.error) p.reject(new Error(data.error)); else p.resolve(data.vectors);
  };
  worker.onerror = event => {
    for (const p of pending.values()) p.reject(new Error(event.message || "AI model failed to load"));
    pending.clear(); worker?.terminate(); worker = null;
  };
  return worker;
}
export function embedTexts(texts: string[], timeoutMs = 120000): Promise<number[][]> {
  if (typeof Worker === "undefined") return Promise.reject(new Error("This browser cannot run the AI model"));
  const id = ++seq, w = getWorker();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("The AI model took too long to load")); }, timeoutMs);
    pending.set(id, {resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); }});
    w.postMessage({id, texts});
  });
}
/** Starts downloading the model early (e.g. while the user reviews the profile). */
export function warmUpAi() { embedTexts([]).catch(() => {}); }

/** What the AI compares job titles with: the ranked career intentions, else a summary of the CV background. */
export function profileQueryTexts(profile: Profile): {label: string; intent: number; text: string}[] {
  const intents = profile.preferences.intentions.map((s, i) => ({label: s.trim(), intent: i})).filter(q => q.label);
  if (intents.length) return intents.map(q => ({...q, text: queryText(roleQuery(q.label))}));
  const q = profile.qualifications, languages = new Set(q.languages.map(l => l.language.trim().toLowerCase()));
  // Role titles, degrees and skills only: drop generic entries ("Personal project"), notes in brackets and language names.
  const generic = /^(personal|academic|independent|university|team|group|course|side)?\s*(learning\s+)?(project|coursework|work|course)s?$/i;
  const parts = [
    ...(q.experience_entries ?? []).map(e => e.role),
    ...(q.education_entries ?? []).map(e => e.qualification),
    ...q.skills.map(s => s.value).slice(0, 8),
  ].map(s => (s ?? "").replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim()).filter(s => s && !generic.test(s) && !languages.has(s.toLowerCase()));
  const text = [...new Set(parts)].join(", ").slice(0, 400);
  return text ? [{label: "CV background", intent: -1, text: queryText(text)}] : [];
}
export async function profileAiQueries(profile: Profile): Promise<AiQuery[]> {
  const items = profileQueryTexts(profile);
  if (!items.length) return [];
  const vectors = await embedTexts(items.map(i => i.text));
  return items.map((item, i) => ({label: item.label, intent: item.intent, vector: vectors[i]}));
}
