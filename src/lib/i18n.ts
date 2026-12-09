export const locales = ["en", "zh", "de"] as const;
export type Locale = (typeof locales)[number];

export const navigationSections = [
  "upload",
  "matches",
  "applications",
  "heatmap",
  "companies",
] as const;
export const footerSections = ["privacy", "methodology"] as const;
export const sections=[...navigationSections,"privacy","preview","methodology"] as const;
export type Section = (typeof sections)[number];

const dictionaries = {
  en: {
    navigation: "Main navigation",
    language: "Language",
    upload: "Profile",
    matches: "Matches",
    applications: "Applications",
    heatmap: "Job map",
    companies: "Companies",
    privacy: "Privacy",preview:"About",methodology:"Sources & method",
  },
  zh: {
    navigation: "主导航",
    language: "语言",
    upload: "求职资料",
    matches: "匹配职位",
    applications: "申请记录",
    heatmap: "职位地图",
    companies: "公司目录",
    privacy: "隐私",preview:"关于",methodology:"来源与方法",
  },
  de: {
    navigation: "Hauptnavigation",
    language: "Sprache",
    upload: "Profil",
    matches: "Treffer",
    applications: "Bewerbungen",
    heatmap: "Jobkarte",
    companies: "Unternehmen",
    privacy: "Datenschutz",preview:"Über",methodology:"Quellen & Methode",
  },
} as const;

export type Dictionary = (typeof dictionaries)[Locale];

export function isLocale(value: string): value is Locale {
  return locales.some((locale) => locale === value);
}

export function isSection(value: string): value is Section {
  return sections.some((section) => section === value);
}

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}
