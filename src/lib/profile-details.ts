/** Local extraction with owner-defined language keyword normalization and literal CV evidence. */
import { isLevelPrefix, keywordLanguage, keywordPattern, LANGUAGE_ALIASES, normalizedLanguageLevel } from "./language-keywords";
import {extractEducationEntries} from "./education-extraction";
import {extractExperienceEntries} from "./experience-extraction";
export type Verification = "unknown" | "text_mention" | "user_edit";
export type EvidenceField = { value: string | null; evidence: string | null; verification: Verification; context?: "mention" | "coursework" | "learning" | "project" | "language" };
export type Language = EvidenceField & { language: string; level: string | null; proficiency?: string };
type EntryEvidence = { id: string; evidence: string | null; verification: Verification };
export type EducationEntry = EntryEvidence & { school: string; qualification: string; start: string; end: string; ongoing: boolean; expected_graduation: string; courses: string; gpa: string };
export type ExperienceEntry = EntryEvidence & { kind: "employment" | "internship" | "academic_project" | "personal_project" | "training" | "project" | "unknown"; organization: string; role: string; start: string; end: string; ongoing: boolean; description: string };

export const LANGUAGE_NAMES = ["Arabic", "Bengali", "Bulgarian", "Cantonese", "Catalan", "Chinese", "Croatian", "Czech", "Danish", "Dutch", "English", "Estonian", "Finnish", "French", "Georgian", "German", "Greek", "Gujarati", "Hebrew", "Hindi", "Hungarian", "Indonesian", "Irish", "Italian", "Japanese", "Korean", "Latvian", "Lithuanian", "Malay", "Mandarin", "Norwegian", "Persian", "Polish", "Portuguese", "Romanian", "Russian", "Serbian", "Slovak", "Slovenian", "Spanish", "Swahili", "Swedish", "Tamil", "Thai", "Turkish", "Ukrainian", "Urdu", "Vietnamese", "Welsh"];
const languageAliases: Record<string, string> = { deutsch: "german", englisch: "english", français: "french", español: "spanish", 中文: "chinese", 日本語: "japanese" };
export const canonicalLanguage = (name: string) => (keywordLanguage(name) ?? languageAliases[name.trim().toLowerCase()] ?? name.trim()).toLowerCase();
export const displayLanguage = (name: string) => keywordLanguage(name) ?? LANGUAGE_NAMES.find(x => canonicalLanguage(x) === canonicalLanguage(name)) ?? name.trim().replace(/^\p{L}/u, letter => letter.toUpperCase());
export function languageSuggestions(query: string, selected: string[] = []): string[] {
  const q = query.trim().toLowerCase(), used = new Set(selected.map(canonicalLanguage));
  return [...new Set(LANGUAGE_NAMES.map(displayLanguage))].filter(x => !used.has(canonicalLanguage(x)) && (!q || x.toLowerCase().includes(q) || LANGUAGE_ALIASES.some(alias=>canonicalLanguage(alias)===canonicalLanguage(x)&&alias.toLowerCase().startsWith(q))))
    .sort((a, b) => Number(b.toLowerCase().startsWith(q)) - Number(a.toLowerCase().startsWith(q)) || a.localeCompare(b, "en"));
}
export const explicitLevel = normalizedLanguageLevel;
const escapeRE = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const knownLanguageRE = new RegExp([...new Set([...LANGUAGE_NAMES, ...LANGUAGE_ALIASES, ...Object.keys(languageAliases)])].sort((a,b)=>b.length-a.length).map(keywordPattern).join("|"), "giu");
const headingRE = /^(professional summary|summary|education|educational background|academic background|academic qualifications|Ausbildung|Studium|Bildungsweg|Akademischer Werdegang|Hochschulbildung|教育经历|教育背景|教育經歷|学历|學歷|學歷背景|experience|work experience|professional experience|employment|internships?|Berufserfahrung|Beruflicher Werdegang|Praktika|工作经历|工作经验|工作經歷|工作經驗|projects?(?: and training)?|Projekte|项目经历|項目經歷|skills|technical skills|computer skills|languages?|language skills?|Sprachkenntnisse|Sprachen|语言技能|语言能力|語言能力|語言技能|语言|語言)(?=\s|[:：]|$)\s*[:：]?\s*(.*)$/i;
const languageSectionEndRE = /^(?:Studium|Ausbildung|Bildungsweg|Akademischer Werdegang|Berufserfahrung|Beruflicher Werdegang|Praktika|Projekte|Kenntnisse|Fähigkeiten|Schwerpunkt|教育经历|教育背景|學歷|學歷背景|工作经历|工作经验|工作經歷|工作經驗|项目经历|項目經歷|专业技能|專業技能)(?=\s|[:：]|$)/i;
type Section = "education" | "experience" | "projects" | "languages" | "other";
function sectionFor(heading: string): Section {
  if (/^(?:education|educational background|academic background|academic qualifications|Ausbildung|Studium|Bildungsweg|Akademischer Werdegang|Hochschulbildung|教育经历|教育背景|教育經歷|学历|學歷|學歷背景)$/i.test(heading)) return "education";
  if (/^(?:projects?|Projekte|项目经历|項目經歷)/i.test(heading)) return "projects";
  if (/experience|employment|internship|Berufserfahrung|Beruflicher Werdegang|Praktika|工作经历|工作经验|工作經歷|工作經驗/i.test(heading)) return "experience";
  if (/^languages?|language skills?|^Sprachkenntnisse|^Sprachen|^语言|^語言/i.test(heading)) return "languages";
  return "other";
}
// Headings that only count when they stand alone on a line (they are also ordinary words).
const aloneHeadingRE = /^(?:(relevant experience|practical experience|work history|career history|internship experience|professional experiences?|work experiences?|Praxiserfahrung(?:en)?|Berufliche Erfahrung(?:en)?|Berufspraxis|Praktische Erfahrung(?:en)?|Nebentätigkeiten|Werdegang)|(education (?:&|and) qualifications|academic education|Akademische Ausbildung|Hochschulstudium|Schulbildung|Schulausbildung)|(certifications?|certificates?|awards?|honou?rs(?: (?:&|and) awards)?|interests|hobbies|activities|extracurricular(?: activities)?|volunteer(?:ing| work| experience)?|leadership(?: experience)?|additional information|references|publications|Zertifikate|Auszeichnungen|Interessen|Hobbys|Hobbies|Ehrenamt(?:liches Engagement)?|Engagement|Sonstiges|Weiterbildung(?:en)?|Persönliche Daten|personal (?:details|information)))\s*[:：]?$/i;
function sectionLines(text: string): { line: string; section: Section }[] {
  let section: Section = "other";
  return text.split(/\r?\n/).flatMap(raw => {
    const line = raw.trim().replace(/^\|\s*|\s*\|$/g, ""); if (!line) return [];
    const alone = line.match(aloneHeadingRE);
    if (alone) { section = alone[1] ? "experience" : alone[2] ? "education" : "other"; return []; }
    const heading = line.match(headingRE);
    if (heading) { section = sectionFor(heading[1]); return heading[2] ? [{ line: heading[2], section }] : []; }
    if (section === "languages" && languageSectionEndRE.test(line)) { section = "other"; return []; }
    if (!["experience","projects","languages"].includes(section) && /^(?:School(?:\s*\/\s*Institution)?|Institution|University|College|Hochschule|Universität|Universitaet|Fachhochschule|学校|學校|院校|毕业院校|畢業院校|Degree(?:\s*\/\s*Qualification)?|Qualification|Abschluss|Studienabschluss|学位|學位)\s*[:：]/i.test(line)) section="education";
    return [{ line, section }];
  });
}
export function extractLanguages(text: string): Language[] {
  const found = new Map<string, { entry: Language; claims: string[] }>();
  for (const { line, section } of sectionLines(text)) {
    const hits = [...line.matchAll(knownLanguageRE)];
    const candidates = hits.map((hit, i) => ({ name: hit[0], prefix: line.slice(0,hit.index), tail: line.slice(hit.index! + hit[0].length, hits[i+1]?.index).trim().replace(/^[:(=\-]\s*/, "").replace(/[.,;\s]+$/, "") }));
    // Arbitrary "label: text" pairs are not evidence of a language name.
    // Keep custom names as an explicit user edit in the profile editor only.
    for (const { name, prefix, tail } of candidates) {
      if (/\b(?:no|not|without|lack(?:ing|s)?)\s+(?:[\w-]+\s+){0,3}$/i.test(prefix) || /^(?:(?:not|no|without)\s+(?:spoken|speaking|proficiency|knowledge|skills?)\b|(?:no|not|none)\s*$)/i.test(tail)) continue;
      const before = hits[0]?.[0] === name ? prefix : "";
      const claim = isLevelPrefix(before) || /working towards|learning|target|aim|Ziel|angestrebt|目标|目標|计划|計劃/i.test(before) ? [before,tail].join(" ") : tail;
      if (section !== "languages" && !explicitLevel(claim) && !/\b(?:[ABC][12]|fluent|native|conversational|beginner|intermediate|unassessed|unknown|Muttersprache|Mutter\s+Sprache|Anfänger)\b|母语|母語|初学|初學|[ABC][12]/i.test(claim)) continue;
      const key = canonicalLanguage(name), previous = found.get(key), claims = [...(previous?.claims ?? []), claim];
      const level = explicitLevel(claims.join("; "));
      const evidence = previous && previous.entry.evidence !== line ? previous.entry.evidence + "\n" + line : line;
      found.set(key, { claims, entry: { language: displayLanguage(name), proficiency: level ?? "", value: level, level, evidence, verification: "text_mention", context: "language" } });
    }
  }
  return [...found.values()].map(row => row.entry).sort((a,b)=>a.language.localeCompare(b.language,"en"));
}

export function dateLabel(entry: { start: string; end: string; ongoing: boolean }): string {
  return [entry.start || "Start unknown", entry.ongoing ? "Present" : entry.end || "End unknown"].join(" - ");
}
export function emptyEducation(id: string): EducationEntry {
  return { id, school: "", qualification: "", start: "", end: "", ongoing: false, expected_graduation: "", courses: "", gpa: "", evidence: null, verification: "unknown" };
}
export function emptyExperience(id: string): ExperienceEntry {
  return { id, kind: "unknown", organization: "", role: "", start: "", end: "", ongoing: false, description: "", evidence: null, verification: "unknown" };
}
export function extractEntries(text: string): { education_entries: EducationEntry[]; experience_entries: ExperienceEntry[] } {
  const rows=sectionLines(text);
  return{education_entries:extractEducationEntries(rows,emptyEducation),experience_entries:extractExperienceEntries(rows,emptyExperience)};
}

export const skillAliases: Record<string, string[]> = {
  excel: ["excel"], python: ["python"], sql: ["sql"], "power bi": ["power bi"], "power query": ["power query"],
  "financial modelling": ["financial modelling", "financial modeling", "Finanzmodellierung"], valuation: ["valuation", "Unternehmensbewertung"], accounting: ["accounting", "Rechnungswesen"], "risk analysis": ["risk analysis", "Risikoanalyse"],
  tableau: ["tableau"], r: ["r"], postgresql: ["postgresql", "postgres"], typescript: ["typescript"], javascript: ["javascript"], java: ["java"], "c++": ["c++"], "c#": ["c#"], git: ["git"], docker: ["docker"], pytest: ["pytest"], sap: ["sap"], erp: ["erp"], linux: ["linux"], html: ["html"], css: ["css"], matlab: ["matlab"], stata: ["stata"], spss: ["spss"], sas: ["sas"], aws: ["aws"], azure: ["azure"], word: ["microsoft word"], powerpoint: ["powerpoint", "power point"], "microsoft office": ["microsoft office", "ms office"],
  "financial reporting": ["financial reporting"], "variance analysis": ["variance analysis"], "inventory reconciliation": ["inventory reconciliation"], "order tracking": ["order tracking"], "process documentation": ["process documentation"], "stakeholder coordination": ["stakeholder coordination"], "requirements writing": ["requirements writing"], "data quality": ["data quality", "data-quality"], "software testing": ["software testing"], "qualitative coding": ["qualitative coding"], "research writing": ["research writing"], "environmental sampling": ["environmental sampling"], statistics: ["statistics"], ecology: ["ecology"],
};
export const mentions = (text: string, term: string) => new RegExp(`(^|[^a-z0-9])${escapeRE(term)}(?=$|[^a-z0-9])`, "i").test(text);
function positiveMention(clause: string, aliases: string[]): boolean {
  const analysis = clause.replace(/\b(?:isn['’]t|aren['’]t|hasn['’]t|haven['’]t|don['’]t|doesn['’]t|didn['’]t|can['’]t)\b/gi,"not");
  return aliases.some(alias => {
    const re = new RegExp(`(^|[^a-z0-9])(${escapeRE(alias)})(?=$|[^a-z0-9])`, "gi");
    return [...analysis.matchAll(re)].some(hit => {
      const at = hit.index! + hit[1].length, before = analysis.slice(0, at).split(/\b(?:but|however|yet)\b/i).at(-1) ?? "", after = analysis.slice(at + hit[2].length);
      return !/\b(?:no|not|never|without|lack(?:ing|s)?)\s+(?:[\w-]+\s+){0,5}$/i.test(before)
        && !/^\s*(?:(?:expertise|proficiency|experience|skills?)\s+)?(?:(?:is|are|was)\s+)?not\s+(?:claimed|established|listed|demonstrated|known)/i.test(after);
    });
  });
}
export function extractSkills(text: string, languages: Language[]): EvidenceField[] {
  const clauses = text.split(/\r?\n|[.;](?:\s+|$)|,\s*(?=no\b|not\b)/i).map(x=>x.trim()).filter(Boolean);
  const fields: EvidenceField[] = [];
  for (const [value, aliases] of Object.entries(skillAliases)) {
    const matching = clauses.filter(line => positiveMention(line, aliases));
    const evidence = matching.find(line => /\b(?:course|coursework|academic|training|workshop|learning|in progress)\b/i.test(line)) ?? matching[0];
    if (!evidence) continue;
    const context: EvidenceField["context"] = /\b(?:in progress|currently learning|learning project|not established)\b/i.test(evidence) ? "learning" : /\b(?:course|coursework|academic|training|workshop|introductory)\b/i.test(evidence) ? "coursework" : /\bproject\b/i.test(evidence) ? "project" : "mention";
    fields.push({ value, evidence, verification: "text_mention", context });
  }
  for (const language of languages) fields.push({ value: displayLanguage(language.language), evidence: language.evidence, verification: language.verification, context: "language" });
  return fields;
}
