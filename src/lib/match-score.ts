/**
 * Explainable fit score (0–100) between a confirmed profile and one job's public facts: transparent rules,
 * optionally lifted by an AI signal (semantic similarity of the title, see ai-match.ts).
 * Runs in the browser only. Every point comes with a reason the user can check; nothing is inferred
 * beyond the title, location, work mode, job type and source tags a job actually carries.
 */
import type {Profile} from "./baseline";
import type {AiSignal} from "./ai-match";
import {fold, matchMetroPlaces} from "./metro-places";
import {targetCountries} from "./target-countries";

export type ReasonKind = "match" | "gap" | "info";
export type Reason = {kind: ReasonKind; en: string; zh: string; ai?: boolean};
export type FitBand = "strong" | "good" | "fair" | "low";
export type Fit = {score: number; band: FitBand; reasons: Reason[]; parts: {role: number; skills: number; stage: number; location: number; language: number}; ai_similarity?: number};
export type JobFacts = {title: string; company?: string; location: string | null; city_label?: string | null; countries?: string[]; work_mode?: string; job_category?: string; departments?: string[]; contract_type?: string | null; entry_level?: string | null};

/** Concept groups: a word in a career intention matches a title through any term of its group (EN/DE). */
const CONCEPTS: string[][] = [
  ["finance", "financial", "finanz", "fp&a", "fpa", "treasury", "controlling", "controller", "accounting", "accountant", "buchhalt", "bilanz", "audit", "wirtschaftsprufer", "=tax", "steuerberat", "steuerrefer", "steuerrecht", "steuerfach", "umsatzsteuer", "ertragsteuer", "lohnsteuer", "investment", "banking", "=bank", "valuation", "bewertung", "credit", "kredit", "corporate finance", "m&a"],
  ["analyst", "analytics", "analyse", "analysis", "analytik", "insights", "reporting", "business intelligence"],
  ["data", "daten", "machine learning", "ml", "ai", "ki", "artificial intelligence"],
  ["software", "developer", "entwickler", "programmier", "frontend", "backend", "full stack", "fullstack", "devops", "web"],
  ["engineer", "engineering", "ingenieur", "techniker", "technician"],
  ["marketing", "brand", "growth", "seo", "content", "social media", "communication", "kommunikation"],
  ["sales", "vertrieb", "account executive", "account manager", "business development", "verkauf", "kundenberat"],
  ["consulting", "consultant", "berater", "beratung", "advisory"],
  ["supply chain", "logistik", "logistics", "procurement", "einkauf", "purchasing", "operations", "lager", "warehouse", "disposition"],
  ["hr", "human resources", "personal", "recruit", "talent"],
  ["product", "product manager", "product owner", "produktmanag"],
  ["design", "designer", "ux", "ui", "grafik"],
  ["legal", "jurist", "rechtsanwalt", "lawyer", "compliance"],
  ["research", "forschung", "scientist", "wissenschaft"],
  ["health", "pflege", "nurse", "arzt", "medizin", "therap"],
  ["teaching", "teacher", "lehrer", "dozent", "tutor"],
  ["risk", "risiko"],
  ["strategy", "strategie", "strategic"],
];
const STAGE_WORDS = /^(intern|interns|internship|internships|praktikum|praktikant|praktikantin|werkstudent|working|student|trainee|graduate|junior|thesis|ausbildung|azubi|apprentice|apprenticeship|entry)$/;
const STOP = new Set(["and", "or", "in", "of", "the", "for", "a", "an", "to", "job", "jobs", "role", "roles", "position", "positions", "und", "im", "fur", "der", "die", "das", "mit", "germany", "deutschland", "uk"]);

const STUDENT = /\b(praktik\w*|intern|interns|internship|werkstudent\w*|working student|trainee\w*|thesis|abschlussarbeit|masterarbeit|bachelorarbeit|duales studium|dual study|ausbildung|azubi|apprentice\w*)\b/;
const ENTRY = /\b(junior|graduate|absolvent\w*|berufseinsteiger\w*|einsteiger\w*|entry level|entry-level|associate)\b/;
const SENIOR = /\b(senior|sr|lead|head|principal|director|leiter|leiterin|leitung|vp|vice president|chief|partner|teamlead|teamleiter\w*)\b/;
const GERMAN_TITLE = /\b(mitarbeiter\w*|sachbearbeiter\w*|kaufmann|kauffrau|kaufleute|werkstudent\w*|praktikum|praktikant\w*|ausbildung|leiter\w*|berater\w*|entwickler\w*|ingenieur\w*|fachkraft|fachkrafte|verkaufer\w*|pflege\w*|steuerberater\w*|buchhalter\w*|referent\w*|assistenz|stellvertretend\w*|bereich|abteilung|vollzeit|teilzeit|fur|und|im|zur|zum|mit|der|die|das)\b/;
const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

const words = (s: string) => fold(s).split(/[^\p{L}\p{N}&+#]+/u).filter(Boolean);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Long terms match as substrings (German compounds); short ones, or "=term", must be whole words. */
function hasTerm(text: string, term: string) {
  const whole = term.startsWith("="), t = fold(whole ? term.slice(1) : term);
  return t.length >= 4 && !whole ? text.includes(t) : new RegExp(`(^|[^\\p{L}\\p{N}])${escape(t)}($|[^\\p{L}\\p{N}])`, "u").test(text);
}
/** CV skills match whole words only (plural "s" allowed): "valuation" must not hit "evaluation", nor "German" hit "Germany". */
function hasSkill(text: string, skill: string) {
  const t = fold(skill);
  return !!t && new RegExp(`(^|[^\\p{L}\\p{N}])${escape(t)}s?($|[^\\p{L}\\p{N}])`, "u").test(text);
}
function termsFor(word: string) {
  const group = CONCEPTS.find(g => g.some(term => { const t = fold(term.replace(/^=/, "")); return t === word || (word.length >= 5 && t.length >= 5 && (t.startsWith(word) || word.startsWith(t))); }));
  return group ?? [word];
}
function conceptsIn(text: string) {
  const f = fold(text);
  return CONCEPTS.filter(g => g.some(term => hasTerm(f, term))).map(g => g[0]);
}
function quote(s: string) { return `“${s.trim()}”`; }

const CITY_ALIASES: Record<string, string[]> = {munich: ["munchen"], munchen: ["munich"], cologne: ["koln"], koln: ["cologne"], nuremberg: ["nurnberg"], nurnberg: ["nuremberg"], vienna: ["wien"], wien: ["vienna"], frankfurt: ["frankfurt am main"]};

export type JobLevel = "student" | "entry" | "senior" | "open";
/** Seniority read from the title, source tags and job type only. */
export function jobLevel(job: JobFacts): JobLevel {
  const title = fold(job.title), haystack = title + " " + fold([...(job.departments ?? []), job.job_category ?? "", job.contract_type ?? "", job.entry_level ?? ""].join(" "));
  if (STUDENT.test(haystack) || ["internship", "student", "dual_study", "apprenticeship"].includes(job.job_category ?? "")) return "student";
  if (SENIOR.test(title)) return "senior";
  return ENTRY.test(haystack) ? "entry" : "open";
}

export function scoreJob(profile: Profile, job: JobFacts, ai?: AiSignal): Fit {
  const reasons: Reason[] = [], parts = {role: 0, skills: 0, stage: 0, location: 0, language: 0};
  const title = fold(job.title), extra = fold([...(job.departments ?? []), job.job_category ?? "", job.contract_type ?? "", job.entry_level ?? ""].join(" "));
  const haystack = title + " " + extra;

  // 1. Role fit from ranked career intentions (max 45), else a weaker background fallback (max 25).
  const intentions = profile.preferences.intentions.map(s => s.trim()).filter(Boolean);
  let best = {points: 0, index: -1, matched: [] as string[], total: 0, inTitle: true};
  profile.preferences.intentions.forEach((raw, index) => {
    const tokens = words(raw).filter(w => !STOP.has(w) && !STAGE_WORDS.test(w));
    if (!tokens.length) return;
    const matched = tokens.filter(w => termsFor(w).some(term => hasTerm(haystack, term)));
    const weight = [1, .85, .7][index], fraction = matched.length / tokens.length;
    const points = Math.round(45 * weight * (fraction === 1 ? 1 : fraction * .75));
    const inTitle = matched.every(w => termsFor(w).some(term => hasTerm(title, term)));
    if (points > best.points) best = {points, index, matched, total: tokens.length, inTitle};
  });
  if (best.points > 0) {
    parts.role = best.points;
    const label = quote(profile.preferences.intentions[best.index]);
    const where = best.inTitle ? ["Title", "标题"] : ["Job category", "职位类别"];
    reasons.push(best.matched.length === best.total
      ? {kind: "match", en: `${where[0]} matches your career intention ${best.index + 1}: ${label}`, zh: `${where[1]}符合你的第 ${best.index + 1} 职业意向：${label}`}
      : {kind: "match", en: `${where[0]} partly matches intention ${best.index + 1} ${label} (${best.matched.join(", ")})`, zh: `${where[1]}部分符合第 ${best.index + 1} 意向 ${label}（${best.matched.join("、")}）`});
  } else if (intentions.length) {
    if (!(ai && ai.intent >= 0 && ai.strength > 0)) reasons.push({kind: "gap", en: "Title does not match your career intentions", zh: "标题与你的职业意向不符"});
  } else {
    const background = [profile.qualifications.education.value, profile.qualifications.experience.value, ...(profile.qualifications.education_entries ?? []).map(e => `${e.qualification} ${e.courses}`), ...(profile.qualifications.experience_entries ?? []).map(e => `${e.role} ${e.description}`)].filter(Boolean).join(" ");
    const shared = conceptsIn(background).filter(c => CONCEPTS.find(g => g[0] === c)!.some(term => hasTerm(haystack, term)));
    if (shared.length) {
      parts.role = Math.min(25, 18 + 7 * (shared.length - 1));
      reasons.push({kind: "match", en: `Related to your background: ${shared.join(", ")}`, zh: `与你的背景相关：${shared.join("、")}`});
    }
    reasons.push({kind: "info", en: "Add career intentions to rank by the roles you want", zh: "填写职业意向，可按目标岗位排序"});
  }
  // 1b. AI role fit: meaning-level similarity of the title to an intention (or the CV background).
  // It can raise the role points (synonyms, other languages) but never lowers what the rules found.
  // AI alone reaches at most 80% of a full rule match, so an exact title match stays on top;
  // when rules and AI agree, the AI adds up to 5 points (this separates exact matches from partial ones).
  let aiSimilarity = 0;
  if (ai && ai.strength > 0 && (ai.intent >= 0 ? intentions.length > 0 : intentions.length === 0)) {
    aiSimilarity = ai.similarity;
    const cap = ai.intent >= 0 ? 45 * ([1, .85, .7][ai.intent] ?? .7) : 25, points = Math.round(cap * .8 * ai.strength);
    const target = ai.intent >= 0 ? `your career intention ${ai.intent + 1} ${quote(ai.label)}` : "your CV background";
    const targetZh = ai.intent >= 0 ? `你的第 ${ai.intent + 1} 职业意向 ${quote(ai.label)}` : "你的简历背景";
    if (points > parts.role) {
      parts.role = points;
      for (let i = reasons.length - 1; i >= 0; i--) if (/^(Title|Job category) partly matches|^Related to your background/.test(reasons[i].en)) reasons.splice(i, 1);
      reasons.push({kind: "match", en: `AI: title is close in meaning to ${target}`, zh: `AI：标题与${targetZh}语义相近`, ai: true});
    } else if (parts.role > 0 && ai.strength >= .5) {
      parts.role += Math.round(5 * ai.strength);
      reasons.push({kind: "match", en: `AI agrees: close in meaning to ${target}`, zh: `AI 判断一致：与${targetZh}语义相近`, ai: true});
    }
  }

  // 2. Skills named in the title or source tags (max 15).
  const skills = profile.qualifications.skills.map(s => s.value?.trim()).filter((s): s is string => !!s);
  const hits = [...new Set(skills.filter(s => hasSkill(haystack, s)))];
  if (hits.length) {
    parts.skills = Math.min(15, hits.length * 8);
    reasons.push({kind: "match", en: `Mentions your skill${hits.length > 1 ? "s" : ""}: ${hits.join(", ")}`, zh: `提到你的技能：${hits.join("、")}`});
  }

  // 3. Seniority vs. your experience stage (−20…+15).
  const level = jobLevel(job);
  const stage = profile.preferences.experience_stage;
  const table: Record<string, Record<string, number>> = {
    "Student / internship": {student: 15, entry: 8, open: -5, senior: -20},
    "Entry level": {student: 0, entry: 15, open: 6, senior: -12},
    "Experienced": {student: -15, entry: 2, open: 8, senior: 10},
  };
  if (table[stage]) {
    parts.stage = table[stage][level];
    const label = {student: ["Internship / student role", "实习或学生岗位"], entry: ["Entry-level role", "入门级岗位"], senior: ["Senior role", "资深岗位"], open: ["No seniority stated", "未注明资历要求"]}[level];
    if (parts.stage >= 8) reasons.push({kind: "match", en: `${label[0]} — fits your stage`, zh: `${label[1]}，符合你的经验阶段`});
    else if (parts.stage < 0 && level === "open") reasons.push({kind: "gap", en: "Regular role — not marked as an internship or student job", zh: "常规岗位，未标注为实习或学生岗位"});
    else if (parts.stage < 0) reasons.push({kind: "gap", en: `${label[0]} — likely outside your stage`, zh: `${label[1]}，可能与你的经验阶段不符`});
  } else if (level === "senior") reasons.push({kind: "info", en: "Senior role", zh: "资深岗位"});

  // 4. Location preference (−20…+20). Preferences never hide jobs, they only rank.
  const city = profile.preferences.city.trim(), country = profile.preferences.country.trim();
  const jobCountries = job.countries ?? [];
  if (job.work_mode === "remote") reasons.push({kind: "info", en: "Remote role", zh: "远程岗位"});
  if (city) {
    const target = fold(city), names = [target, ...(CITY_ALIASES[target] ?? [])];
    const jobCity = fold(job.city_label ?? ""), jobLocation = fold(job.location ?? "");
    const want = matchMetroPlaces(city).find(h => h.place), got = matchMetroPlaces(job.location, jobCountries);
    if (names.some(n => jobCity === n || hasTerm(jobLocation, n)) || (want && got.some(h => h.place === want.place))) {
      parts.location = 20; reasons.push({kind: "match", en: `In your preferred city: ${city}`, zh: `位于你的偏好城市：${city}`});
    } else if (want && got.some(h => h.metro === want.metro)) {
      parts.location = 14; reasons.push({kind: "match", en: `Within about 30 km of ${city}`, zh: `距离${city}约 30 公里以内`});
    } else {
      reasons.push({kind: "gap", en: `Not in ${city}`, zh: `不在${city}`});
    }
  }
  // Target countries (several allowed). A job whose known countries are all outside them loses points,
  // so it sinks in the ranking but stays visible. Unrecognised names and jobs without a country never lose points.
  const targets = country ? targetCountries(country).codes : [];
  if (targets.length && jobCountries.length) {
    if (jobCountries.some(c => targets.includes(c))) {
      if (parts.location < 14) { parts.location = Math.max(parts.location, 10); reasons.push({kind: "match", en: `In your preferred country: ${country}`, zh: `位于你的偏好国家：${country}`}); }
    } else {
      parts.location = job.work_mode === "remote" ? -10 : -20;
      reasons.push({kind: "gap", en: `Outside your target countries: ${country}`, zh: `不在你的目标国家：${country}`});
    }
  }

  // 5. Working language, inferred only from the title's language and labelled as likely (−12…+5).
  const german = profile.qualifications.languages.find(l => fold(l.language) === "german" || fold(l.language) === "deutsch");
  const germanLevel = LEVELS.indexOf((german?.level ?? german?.proficiency ?? "").toUpperCase());
  const titleGerman = GERMAN_TITLE.test(title);
  const prefs = profile.preferences.job_languages.map(fold);
  if (titleGerman) {
    if (germanLevel >= 3) { parts.language = 3; reasons.push({kind: "match", en: `German title — you listed German ${german!.level ?? german!.proficiency}`, zh: `德语标题，你的德语为 ${german!.level ?? german!.proficiency}`}); }
    else { parts.language = -12; reasons.push({kind: "gap", en: german ? `German title — German is probably needed (you listed ${german.level ?? german.proficiency ?? "an unknown level"})` : "German title — German is probably needed", zh: german ? `德语标题，可能需要德语（你填写的是 ${german.level ?? german.proficiency ?? "未知等级"}）` : "德语标题，可能需要德语"}); }
    if (prefs.some(p => p === "german" || p === "deutsch")) parts.language += 2;
  } else if (prefs.includes("english") && /[a-z]/.test(title)) {
    parts.language = 5; reasons.push({kind: "match", en: "English title — matches your preferred job language", zh: "英文标题，符合你的偏好工作语言"});
  }

  const score = Math.max(0, Math.min(100, parts.role + parts.skills + parts.stage + parts.location + parts.language));
  const band: FitBand = score >= 65 ? "strong" : score >= 45 ? "good" : score >= 25 ? "fair" : "low";
  const order = {match: 0, gap: 1, info: 2};
  return {score, band, parts, reasons: reasons.sort((a, b) => order[a.kind] - order[b.kind]), ...(aiSimilarity ? {ai_similarity: aiSimilarity} : {})};
}

export const BAND_LABELS: Record<FitBand, [string, string]> = {strong: ["Strong match", "高度匹配"], good: ["Good match", "较为匹配"], fair: ["Possible match", "可以考虑"], low: ["Low match", "匹配度低"]};
