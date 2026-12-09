import database from "../data/language-keywords.json";

export const LANGUAGE_KEYWORDS = database;
const normalize = (text: string) => text.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("en");
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// CJK labels can touch CEFR codes. Latin aliases must not match inside another word.
export function keywordPattern(term: string): string {
  const body = escape(term).replace(/\s+/g, "\\s+");
  return /[A-Za-zÀ-ž]/.test(term) ? `(?<![\\p{L}])${body}(?![\\p{L}])` : body;
}
const aliases = new Map(database.languages.flatMap(row => row.aliases.map(alias => [normalize(alias), row.name] as const)));
export const LANGUAGE_ALIASES = database.languages.flatMap(row => row.aliases);
export function keywordLanguage(name: string): string | undefined { return aliases.get(normalize(name)); }

const rules = database.proficiency_rules.map(row => ({ level: row.level, pattern: new RegExp(row.aliases.map(alias => normalize(alias)==="native" ? "(?:^|[;,])\\s*native\\s*(?=$|[;,])" : keywordPattern(alias)).join("|"), "iu") }));
export function isLevelPrefix(value: string): boolean {
  const text = normalize(value).replace(/[：:;,()]/g," ").trim().replace(/\s+(?:of|in|von|für)$/i,"").trim();
  return /^[abc][12]$/.test(text) || database.proficiency_rules.some(rule=>rule.aliases.some(alias=>normalize(alias)===text));
}
export function normalizedLanguageLevel(value: string): string | null {
  const text = value.normalize("NFKC").replace(/[()]/g," ");
  if (/\b(?:unassessed|unknown|not|no|without|working towards|learning|in progress|aim|target|nicht|keine?|ohne|unbekannt|unbewertet|lernziel|angestrebt)\b|未评估|未評估|未知|目标|目標|计划|計劃|非母语|非母語|不是母语|不是母語|不会|不會|不懂/i.test(text)) return null;
  const levels = new Set<string>([...text.matchAll(/(?<![A-Za-z0-9])([ABC][12])(?![A-Za-z0-9])/gi)].map(hit => hit[1].toUpperCase()));
  for (const rule of rules) if (rule.pattern.test(text)) levels.add(rule.level);
  return levels.size === 1 ? [...levels][0] : null;
}
