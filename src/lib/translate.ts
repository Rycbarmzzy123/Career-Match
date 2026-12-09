import { deText } from "./de";

/** Interface text for a locale: components pass (English, Chinese); German comes from de.ts. */
export const translator = (locale: string) => (en: string, zh: string) => locale === "zh" ? zh : locale === "de" ? deText(en) : en;
/** Same for an [English, Chinese] tuple. */
export const pickPair = (locale: string, pair: readonly [string, string]) => locale === "zh" ? pair[1] : locale === "de" ? deText(pair[0]) : pair[0];
/** Locale used for numbers and dates. */
export const numberLocale = (locale: string) => locale === "zh" ? "zh-CN" : locale === "de" ? "de-DE" : "en-GB";
/** Value for <html lang>. */
export const htmlLang = (locale: string): "en" | "zh-Hans" | "de" => locale === "zh" ? "zh-Hans" : locale === "de" ? "de" : "en";
