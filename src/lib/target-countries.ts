/**
 * Reads the profile's free-text "Country" field into ISO country codes. Several countries may be
 * listed ("Germany, United Kingdom", "德国 / 英国"); "EU" and "Europe" expand to their member lists.
 * Names the list does not know are returned separately so the UI can say so and scoring never
 * penalises jobs because of a typo.
 */
import {fold} from "./metro-places";

const NAMES: [string, string[]][] = [
  ["AT", ["Austria", "Österreich", "奥地利"]], ["BE", ["Belgium", "Belgien", "Belgique", "比利时"]], ["BG", ["Bulgaria", "Bulgarien", "保加利亚"]],
  ["HR", ["Croatia", "Kroatien", "克罗地亚"]], ["CY", ["Cyprus", "Zypern", "塞浦路斯"]], ["CZ", ["Czech Republic", "Czechia", "Tschechien", "捷克"]],
  ["DK", ["Denmark", "Dänemark", "丹麦"]], ["EE", ["Estonia", "Estland", "爱沙尼亚"]], ["FI", ["Finland", "Finnland", "芬兰"]],
  ["FR", ["France", "Frankreich", "法国"]], ["DE", ["Germany", "Deutschland", "德国"]], ["GR", ["Greece", "Griechenland", "希腊"]],
  ["HU", ["Hungary", "Ungarn", "匈牙利"]], ["IE", ["Ireland", "Irland", "爱尔兰"]], ["IT", ["Italy", "Italien", "Italia", "意大利"]],
  ["LV", ["Latvia", "Lettland", "拉脱维亚"]], ["LT", ["Lithuania", "Litauen", "立陶宛"]], ["LU", ["Luxembourg", "Luxemburg", "卢森堡"]],
  ["MT", ["Malta", "马耳他"]], ["NL", ["Netherlands", "The Netherlands", "Niederlande", "Holland", "荷兰"]], ["PL", ["Poland", "Polen", "Polska", "波兰"]],
  ["PT", ["Portugal", "葡萄牙"]], ["RO", ["Romania", "Rumänien", "罗马尼亚"]], ["SK", ["Slovakia", "Slowakei", "斯洛伐克"]],
  ["SI", ["Slovenia", "Slowenien", "斯洛文尼亚"]], ["ES", ["Spain", "Spanien", "España", "西班牙"]], ["SE", ["Sweden", "Schweden", "瑞典"]],
  ["GB", ["United Kingdom", "UK", "Great Britain", "Britain", "England", "Scotland", "Wales", "Northern Ireland", "Großbritannien", "Vereinigtes Königreich", "英国", "英格兰", "苏格兰"]],
  ["CH", ["Switzerland", "Schweiz", "Suisse", "瑞士"]], ["NO", ["Norway", "Norwegen", "挪威"]], ["IS", ["Iceland", "Island", "冰岛"]],
];
export const EU27 = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const GROUPS: [string[], string[]][] = [
  [["EU", "European Union", "Europäische Union", "欧盟"], EU27],
  [["Europe", "Europa", "欧洲"], [...EU27, "GB", "CH", "NO", "IS"]],
];
const LOOKUP = new Map<string, string[]>();
for (const [code, names] of NAMES) { LOOKUP.set(fold(code), [code]); for (const n of names) LOOKUP.set(fold(n), [code]); }
for (const [names, codes] of GROUPS) for (const n of names) LOOKUP.set(fold(n), codes);

/** "Germany, UK" → {codes:["DE","GB"], unknown:[]}; "Narnia" → {codes:[], unknown:["Narnia"]}. */
export function targetCountries(input: string): {codes: string[]; unknown: string[]} {
  const codes = new Set<string>(), unknown: string[] = [];
  for (const raw of input.split(/[,;/、，；|+]|\s+(?:or|and|und|oder|&)\s+|[或和]/)) {
    const part = raw.trim();
    if (!part) continue;
    const hit = LOOKUP.get(fold(part).replace(/^the\s+/, ""));
    if (hit) hit.forEach(c => codes.add(c)); else unknown.push(part);
  }
  return {codes: [...codes], unknown};
}
