import type {Metadata} from "next";
import {getDictionary,isLocale,isSection,type Locale} from "./i18n";
import {htmlLang,pickPair} from "./translate";

export const REQUEST_LOCALE_HEADER="x-careermatch-route-locale";
export const htmlLanguage=(locale:string)=>htmlLang(locale);
export const routeLocale=(pathname:string):Locale=>isLocale(pathname.split("/")[1])?pathname.split("/")[1] as Locale:"en";
export const requestHtmlLanguage=(values:{get:(key:string)=>string|null})=>htmlLanguage(values.get(REQUEST_LOCALE_HEADER)??"en");
/** No canonical/OG/sitemap origin is invented for the unreleased local preview. */
export function metadataFor(locale:string,section:string):Metadata{
  const lang=isLocale(locale)?locale:"en",dictionary=getDictionary(lang),title=isSection(section)?dictionary[section]:"CareerMatch";
  const descriptions:Record<string,[string,string]>={heatmap:["Jobs from connected employers with source-supported locations. Private synthetic-only preview; market coverage and qualifications are limited.","查看已接入雇主及有来源依据的职位地点。仅供合成数据的本地预览；市场覆盖与资格信息有限。"],upload:["Review a synthetic CV and editable profile locally in this tab.","在当前标签页本地核对合成简历与可编辑资料。"],matches:["Compare the declared connected-source pool locally. Qualification requirements remain unknown.","在本地比较已声明的接入职位池；资格要求仍待核查。"],applications:["Manage application notes locally on this device; separate export and clear controls.","在本设备管理申请备注，并独立导出或清除。"],privacy:["Understand CV memory, local application storage and separate public-job requests.","了解简历内存、申请记录本地存储及独立的公开职位请求。"]};
  return{title:`${title} | CareerMatch`,description:pickPair(lang,descriptions[section]??["CareerMatch private preview. Public release pending.","CareerMatch 本地预览，公开发布待验收。"]),robots:{index:false,follow:false}};
}
