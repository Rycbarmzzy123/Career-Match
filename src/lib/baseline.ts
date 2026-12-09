/** Additive, browser-memory adapter; legacy summaries and language fields remain accepted. */
import { canonicalLanguage, displayLanguage, extractEntries, extractLanguages, extractSkills, explicitLevel, skillAliases, mentions, type EvidenceField, type Language, type EducationEntry, type ExperienceEntry } from "./profile-details";
export { mentions } from "./profile-details";
export type { EvidenceField, Language, EducationEntry, ExperienceEntry } from "./profile-details";
import { scoreJob, type Fit, type JobFacts } from "./match-score";
import type { AiSignal } from "./ai-match";
export const PROFILE_VERSION = "0.2+eng007.1";
export const METHOD = "rule-fit-2026-11-04";
export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const MAX_CV_BYTES = 100_000;
export const MAX_DOCUMENT_BYTES = 5_000_000;
export type Profile = {
  profile_version: string; confirmed_by_user: boolean;
  qualifications: { skills: EvidenceField[]; languages: Language[]; education: EvidenceField; experience: EvidenceField; education_entries?: EducationEntry[]; experience_entries?: ExperienceEntry[] };
  preferences: { country: string; city: string; intentions: [string, string, string]; job_languages: string[]; experience_stage: string };
};
export type Job = { job_id: string; source: "greenhouse" | "personio" | "recruitee" | "teamtailor" | "workable" | "official_html" | "himalayas" | "arbeitnow" | "jooble" | "reed" | "adzuna" | "lever" | "ashby"; source_url: string; board_token: string; post_id: number | string; company: string; title: string; location: string | null; fetched_at: string; jd: string };
export type Snapshot = { snapshot_id: string; fetched_at: string; source: "greenhouse"; jobs: Job[]; boards: { token: string; fetched: number; kept: number; status: string }[]; selection: string };
export type Check = { language: string; status: "conflict" | "unknown" | "declared_meets" | "preferred_gap" | "not_required"; cv: string | null; jd: string };
export type Match = { job: Job; rank: number | null; score: number; method: string; evidence: { skill: string; cv: string; jd: string }[]; known_conflicts: Check[]; checks: Check[]; unknowns: string[]; preference_notes: string[]; fit: Fit };
export const SYNTHETIC_CV = `SYNTHETIC CV - no real person; not user-test evidence
Education: MSc Finance, Example University, 2024-2026.
Internship: assisted financial modelling and valuation for a fictional finance team.
Skills: Excel, Python, SQL.
Languages: English C1, German B1.
Career interest: finance analytics internships in Germany.`;
const unknown = (): EvidenceField => ({ value: null, evidence: null, verification: "unknown" });
export function validateCV(text: string): string {
  if (new TextEncoder().encode(text).length > MAX_CV_BYTES) throw new Error("Extracted CV text exceeds 100 KB. Use a shorter CV or pasted excerpt.");
  if (!text.trim()) throw new Error("Enter CV text or choose a non-empty TXT file.");
  if (/\u0000|\uFFFD/.test(text) || /^%PDF-/i.test(text)) throw new Error("This is not readable text. Choose the actual TXT/PDF/DOCX file or paste readable text.");
  return text.trim();
}
export function validateFile(name: string, size: number): void {
  if (!/\.(txt|pdf|docx)$/i.test(name)) throw new Error("Unsupported file. Choose TXT, text PDF or DOCX; legacy DOC and OCR are not supported.");
  const isText = /\.txt$/i.test(name);
  if (size > (isText ? MAX_CV_BYTES : MAX_DOCUMENT_BYTES)) throw new Error(`File exceeds the ${isText ? "100 KB TXT" : "5 MB document"} limit.`);
  if (!size) throw new Error("The file is empty. Choose a non-empty TXT, PDF or DOCX file.");
}
export function extractProfile(raw: string): Profile {
  const text = validateCV(raw), lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const languages = extractLanguages(text), skills = extractSkills(text, languages);
  const labelled = (re: RegExp): EvidenceField => {
    const line = lines.find(s => re.test(s));
    return line ? { value: line.replace(re, "").trim() || null, evidence: line, verification: "text_mention" } : unknown();
  };
  return { profile_version: PROFILE_VERSION, confirmed_by_user: false,
    qualifications: { skills, languages, education: labelled(/^Education\s*:\s*/i), experience: labelled(/^(?:Experience|Internship)\s*:\s*/i), ...extractEntries(text) },
    preferences: { country: "", city: "", intentions: ["", "", ""], job_languages: [], experience_stage: "" } };
}
export function editField(value: string): EvidenceField {
  // Preserve editing whitespace. Normalisation belongs at the confirmation boundary.
  return { value: value || null, evidence: value.trim() ? "User edit — self-declared, not independently verified." : null, verification: value.trim() ? "user_edit" : "unknown" };
}
export function normalizeProfile(profile: Profile): Profile {
  const field = (f: EvidenceField): EvidenceField => f.value?.trim() ? { ...f, value: f.value.trim() } : unknown();
  const entries = <T extends object>(items: T[] | undefined): T[] | undefined => items?.map(entry => Object.fromEntries(Object.entries(entry).map(([k,v]) => [k, typeof v === "string" && k !== "evidence" ? v.trim() : v])) as T);
  const education_entries = entries(profile.qualifications.education_entries), experience_entries = entries(profile.qualifications.experience_entries);
  return { ...profile, qualifications: { ...profile.qualifications,
    skills: profile.qualifications.skills.map(field).filter(f => f.value !== null),
    languages: profile.qualifications.languages.filter(l => l.language.trim()).map(l => {
      const proficiency = (l.proficiency ?? l.value ?? l.level ?? "").trim();
      const level = explicitLevel(proficiency);
      return { ...l, language: displayLanguage(l.language), proficiency: level ?? "", value: level, level };
    }),
    education: field(profile.qualifications.education), experience: field(profile.qualifications.experience),
    ...(education_entries ? { education_entries } : {}), ...(experience_entries ? { experience_entries } : {}),
  }, preferences: { ...profile.preferences, country: profile.preferences.country.trim(), city: profile.preferences.city.trim(),
    intentions: profile.preferences.intentions.map(s => s.trim()) as [string,string,string],
    job_languages: [...new Map(profile.preferences.job_languages.map(s => s.trim()).filter(Boolean).map(s => [canonicalLanguage(s), displayLanguage(s)])).values()],
    experience_stage: profile.preferences.experience_stage.trim(),
  } };
}
/** Conservative port of the historical CEFR gate: ambiguity is never a pass. */
export function languageChecks(profile: Profile, jd: string): Check[] {
  const checks: Check[] = [];
  let section: "required" | "preferred" | null = null;
  for (const raw of jd.split(/\n|(?<=[.!?])\s+/)) {
    const line = raw.trim();
    if (/^(must have|requirements|required|qualifications|Voraussetzungen):?$/i.test(line)) { section = "required"; continue; }
    if (/^(nice to have|preferred|optional):?$/i.test(line)) { section = "preferred"; continue; }
    if (/^(benefits|perks|about us|our process|why us):?$/i.test(line)) { section = null; continue; }
    for (const language of ["german", "english"] as const) {
      const word = language === "german" ? "German|Deutsch" : "English|Englisch";
      if (!new RegExp(`\\b(?:${word})\\b`, "i").test(line)) continue;
      if (!/\b(?:[ABC][12]|fluent|fluency|native|speak|speaking|Sprachkenntnisse)\b/i.test(line)) continue;
      const candidates = profile.qualifications.languages.filter(l => canonicalLanguage(l.language) === language);
      const levels = new Set(candidates.map(l => l.proficiency === undefined ? l.level : explicitLevel(l.proficiency)));
      const candidate = candidates[0];
      const candidateLevel = levels.size === 1 ? [...levels][0] : null;
      const required = line.match(new RegExp(`\\b(?:${word})\\b.{0,30}?\\b([ABC][12])\\b`, "i"))?.[1].toUpperCase();
      const negated = /\b(?:not required|not necessary|not mandatory|not essential|not a requirement|no .{0,24}required|nicht erforderlich|nicht zwingend|nicht notwendig|keine .{0,24}Voraussetzung)\b/i.test(line);
      const ambiguous = /\b(?:or|oder|either|alternativ)\b/i.test(line) || /\b(?:German|Deutsch)\b.*\b(?:English|Englisch)\b|\b(?:English|Englisch)\b.*\b(?:German|Deutsch)\b/i.test(line) || (line.match(/\b[ABC][12]\b/gi)?.length ?? 0) > 1;
      const preferred = /\b(?:preferred|preferably|optional|bonus|wünschenswert)\b|nice to have|von Vorteil|kein Muss/i.test(line) || section === "preferred";
      const mandatory = /\b(?:must|required|requirement|mandatory|minimum|Voraussetzung|erforderlich|zwingend|mindestens|musst)\b/i.test(line) || section === "required";
      let status: Check["status"] = "unknown";
      if (negated) status = "not_required";
      else if (!ambiguous && required && candidateLevel && (mandatory || preferred)) {
        const a = LEVELS.indexOf(candidateLevel as typeof LEVELS[number]), b = LEVELS.indexOf(required as typeof LEVELS[number]);
        if (a >= 0 && b >= 0) status = a >= b ? "declared_meets" : preferred ? "preferred_gap" : "conflict";
      }
      checks.push({ language, status, cv: candidate?.evidence ?? null, jd: line });
    }
  }
  return checks;
}
export function rankJobs(profile: Profile, jobs: Job[], ai?: Map<string, AiSignal>): Match[] {
  if (!profile.confirmed_by_user) throw new Error("Review and confirm the profile before matching.");
  profile = normalizeProfile(profile);
  const results = jobs.map(job => {
    const checks = languageChecks(profile, job.jd);
    const evidence: Match["evidence"] = [];
    for (const skill of profile.qualifications.skills) {
      if (!skill.value || !skill.evidence) continue;
      const aliases = skillAliases[skill.value.toLowerCase()] ?? [skill.value];
      const jd = job.jd.split(/\n|(?<=[.!?])\s+/).find(line => aliases.some(a => mentions(line, a)));
      if (jd) evidence.push({ skill: skill.value, cv: skill.evidence, jd });
    }
    const fit = scoreJob(profile, job as Job & JobFacts, ai?.get(job.job_id));
    // Skill evidence found in a full description adds to the title/tag skill points (bounded).
    const score = Math.min(100, fit.score + Math.min(evidence.length, 5) * 2);
    const unknowns = ["Full eligibility, experience duration, education requirements, work authorisation and unparsed wording are not assessed."];
    if (!checks.length) unknowns.push("No supported explicit German/English language criterion extracted.");
    for (const c of checks.filter(c => c.status === "unknown")) unknowns.push(`Unresolved ${c.language} criterion: ${c.jd}`);
    return { job, rank: null, score, method: METHOD, evidence, checks, known_conflicts: checks.filter(c => c.status === "conflict"), unknowns, preference_notes: fit.reasons.map(r => r.en), fit: { ...fit, score } } as Match;
  });
  results.sort((a,b) => Number(!!a.known_conflicts.length) - Number(!!b.known_conflicts.length) || b.score - a.score || (b.fit?.ai_similarity ?? 0) - (a.fit?.ai_similarity ?? 0) || a.job.title.length - b.job.title.length || a.job.job_id.localeCompare(b.job.job_id, "en"));
  let rank = 0;
  for (const result of results) if (!result.known_conflicts.length) result.rank = ++rank;
  return results;
}
