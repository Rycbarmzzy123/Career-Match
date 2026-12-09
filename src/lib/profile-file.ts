import { PROFILE_VERSION, type Profile } from "./baseline";
import type { EducationEntry, EvidenceField, ExperienceEntry, Language, Verification } from "./profile-details";

/*
 * Save / reload the editable profile as a file the user keeps.
 * The file is created in the browser and saved by the user; nothing is sent anywhere.
 * Loading rebuilds a profile from known fields only, with type and size checks, so a
 * damaged or hand-edited file cannot inject unexpected data into the page.
 */
export const PROFILE_FILE_FORMAT = "careermatch-profile";
export const MAX_PROFILE_FILE_BYTES = 1_000_000;

export function profileFile(profile: Profile, now = new Date()): { name: string; text: string } {
  const day = now.toISOString().slice(0, 10);
  const body = { format: PROFILE_FILE_FORMAT, version: 1, saved_at: now.toISOString(), note: "CareerMatch profile. Contains details from your CV; keep it private. Load it on the Profile page.", profile: { ...profile, confirmed_by_user: false } };
  return { name: `careermatch-profile-${day}.json`, text: JSON.stringify(body, null, 2) };
}

export class ProfileFileError extends Error {}
const LIMIT = 200, TEXT = 5000;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const str = (v: unknown, max = TEXT) => (typeof v === "string" ? v.slice(0, max) : "");
const strOrNull = (v: unknown) => (typeof v === "string" ? v.slice(0, TEXT) : null);
const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, LIMIT) : []);
const verification = (v: unknown): Verification => (v === "text_mention" || v === "user_edit" ? v : "unknown");
const CONTEXTS = ["mention", "coursework", "learning", "project", "language"] as const;
function field(v: unknown): EvidenceField {
  const o = obj(v), context = CONTEXTS.find(c => c === o.context);
  return { value: strOrNull(o.value), evidence: strOrNull(o.evidence), verification: verification(o.verification), ...(context ? { context } : {}) };
}
const KINDS: ExperienceEntry["kind"][] = ["employment", "internship", "academic_project", "personal_project", "training", "project", "unknown"];

/** Profile from a saved file's text; throws ProfileFileError when it is not a CareerMatch profile. */
export function profileFromFile(text: string): Profile {
  if (new TextEncoder().encode(text).length > MAX_PROFILE_FILE_BYTES) throw new ProfileFileError("too_large");
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new ProfileFileError("not_json"); }
  const root = obj(data);
  if (root.format !== PROFILE_FILE_FORMAT || root.version !== 1) throw new ProfileFileError("not_profile");
  const p = obj(root.profile), q = obj(p.qualifications), pref = obj(p.preferences);
  const intentions = list(pref.intentions).map(v => str(v, 200));
  const languages: Language[] = list(q.languages).map(v => { const o = obj(v); return { ...field(o), language: str(o.language, 80), level: strOrNull(o.level), proficiency: str(o.proficiency, 20) }; }).filter(l => l.language.trim());
  const education_entries: EducationEntry[] = list(q.education_entries).map((v, i) => { const o = obj(v); return { id: `education-${i + 1}`, school: str(o.school, 300), qualification: str(o.qualification, 300), start: str(o.start, 40), end: str(o.end, 40), ongoing: o.ongoing === true, expected_graduation: str(o.expected_graduation, 40), courses: str(o.courses), gpa: str(o.gpa, 80), evidence: strOrNull(o.evidence), verification: verification(o.verification) }; });
  const experience_entries: ExperienceEntry[] = list(q.experience_entries).map((v, i) => { const o = obj(v); return { id: `experience-${i + 1}`, kind: KINDS.find(k => k === o.kind) ?? "unknown", organization: str(o.organization, 300), role: str(o.role, 300), start: str(o.start, 40), end: str(o.end, 40), ongoing: o.ongoing === true, description: str(o.description), evidence: strOrNull(o.evidence), verification: verification(o.verification) }; });
  return {
    profile_version: PROFILE_VERSION, confirmed_by_user: false,
    qualifications: { skills: list(q.skills).map(field).filter(f => f.value?.trim()), languages, education: field(q.education), experience: field(q.experience), education_entries, experience_entries },
    preferences: { country: str(pref.country, 100), city: str(pref.city, 100), intentions: [intentions[0] ?? "", intentions[1] ?? "", intentions[2] ?? ""], job_languages: list(pref.job_languages).map(v => str(v, 80)).filter(Boolean), experience_stage: str(pref.experience_stage, 60) },
  };
}
