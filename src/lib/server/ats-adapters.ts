/** Per-ATS public job-board adapters: endpoint, parsing and approved navigation hosts. Metadata only. */
import {ATS_PROVIDERS,type Ats,type SourceRegistration} from "../public-jobs";
import {locationCountries} from "../market-geography";
import {parseScout24List,SCOUT_ENDPOINT} from "./scout24-html";

/** One job post reduced to the metadata fields the index keeps. */
export type NormalizedPost={
  post_id:number|string;title:string;location:string|null;url:string;updated_at:string|null;
  /** ISO-3166 alpha-2 codes from structured ATS fields; "ZZ" marks a named non-market country. null = no structured country. */
  countries:string[]|null;
};
export type ParsedPage={items:unknown[];total:number|null;next:boolean};
type Adapter={
  /** Data endpoint for a page (0-based). */
  endpoint(s:SourceRegistration,page:number):string;
  /** Hosts an official job URL may point to (plus the registration's approved_job_hosts). */
  hosts(s:SourceRegistration):string[];
  /** Splits a response body into raw items. Throws if the body is malformed or incomplete. */
  parse(body:string,s:SourceRegistration):ParsedPage;
  /** Projects one raw item; null means an interest pool / non-published post. Throws on invalid records. */
  normalize(item:unknown,s:SourceRegistration):NormalizedPost|null;
  /** Conditional requests are only sent for single-request boards. */
  paged:boolean;
};

export const TEAMTAILOR_PAGE_SIZE=100;
export const MAX_PAGES=30;
const GREENHOUSE_HOSTS=["boards.greenhouse.io","job-boards.greenhouse.io","boards.eu.greenhouse.io","job-boards.eu.greenhouse.io"];
const HOST=/^(?=.{4,150}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const INSTANCE:Record<Ats,(instance:string)=>boolean>={
  greenhouse:i=>i==="global",
  workable:i=>i==="global",
  recruitee:i=>/^[a-z0-9-]{1,63}\.recruitee\.com$/.test(i),
  personio:i=>/^[a-z0-9-]{1,63}\.jobs\.personio\.(?:de|com)$/.test(i),
  // Teamtailor tenants can serve the feed from a verified custom careers domain.
  teamtailor:i=>HOST.test(i)&&!/(?:^|\.)(?:localhost|local|internal|lan)$/.test(i),
  official_html:i=>i==="scout24",
};
export function validInstance(ats:Ats,instance:string){return INSTANCE[ats](instance);}

const obj=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("Record is not an object");return v as Record<string,unknown>;};
const text=(v:unknown,max:number)=>typeof v==="string"?v.replace(/\s+/g," ").trim().slice(0,max):"";
const isoDate=(v:unknown)=>{
  if(typeof v!=="string"||!v.trim())return null;
  const t=Date.parse(v.trim().replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC$/,"$1T$2Z"));
  return Number.isFinite(t)?new Date(t).toISOString():null;
};
const positiveId=(v:unknown)=>{const n=typeof v==="string"&&/^\d{1,15}$/.test(v)?Number(v):v;if(!Number.isSafeInteger(n)||Number(n)<=0)throw new Error("Invalid post ID");return Number(n);};
const codeId=(v:unknown)=>{if(typeof v!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(v))throw new Error("Invalid post ID");return v;};
const join=(parts:(string|null|undefined)[])=>parts.map(p=>p?.trim()).filter(Boolean).join(", ");
const unique=(values:string[])=>[...new Set(values.filter(Boolean))];
/** Structured country name (e.g. Teamtailor "United Kingdom") -> code, or "ZZ" when it is named but outside the market. */
function countryFromName(name:string):string|null{
  if(!name)return null;
  const r=locationCountries(name);
  return r.countries.length===1?r.countries[0]:r.outside?"ZZ":null;
}
function json(body:string):unknown{try{return JSON.parse(body);}catch{throw new Error("Invalid source JSON; no removal reconciliation");}}

const XML_ENTITIES:Record<string,string>={amp:"&",lt:"<",gt:">",quot:'"',apos:"'"};
export function xmlText(raw:string|undefined|null):string{
  if(!raw)return"";
  const cdata=raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  const value=cdata?cdata[1]:raw;
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e:string)=>e[0]==="#"?String.fromCodePoint(e[1].toLowerCase()==="x"?parseInt(e.slice(2),16):parseInt(e.slice(1),10)):XML_ENTITIES[e.toLowerCase()]??m).replace(/\s+/g," ").trim();
}
const tag=(block:string,name:string)=>block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`,"i"))?.[1];
const tags=(block:string,name:string)=>[...block.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`,"gi"))].map(m=>m[1]);

const ADAPTERS:Record<Ats,Adapter>={
  official_html:{paged:false,endpoint:()=>SCOUT_ENDPOINT,hosts:()=>['www.scout24.com'],parse(body){const items=parseScout24List(body);return{items,total:items.length,next:false};},normalize(item){return item as NormalizedPost;}},
  greenhouse:{
    paged:false,
    endpoint:s=>`https://boards-api.greenhouse.io/v1/boards/${s.slug}/jobs?content=false`,
    hosts:()=>GREENHOUSE_HOSTS,
    parse(body){
      const raw=obj(json(body));const jobs=raw.jobs,meta=raw.meta as {total?:unknown}|undefined;
      if(!Array.isArray(jobs)||jobs.length>20000||!Number.isInteger(meta?.total)||meta!.total!==jobs.length)throw new Error("Incomplete/malformed metadata inventory; no removals inferred");
      return{items:jobs,total:Number(meta!.total),next:false};
    },
    normalize(item){
      const row=obj(item);
      // A null internal ID marks a Greenhouse prospect post (talent pool), not a vacancy.
      if(row.internal_job_id===null)return null;
      if(!Number.isSafeInteger(row.internal_job_id)||Number(row.internal_job_id)<=0)throw new Error("Unknown/nonpositive underlying ID; cannot verify non-prospect post");
      return{post_id:positiveId(row.id),title:text(row.title,240),location:text((row.location as {name?:unknown}|undefined)?.name,500)||null,url:String(row.absolute_url),updated_at:typeof row.updated_at==="string"&&Number.isFinite(Date.parse(row.updated_at))?row.updated_at:null,countries:null};
    },
  },
  recruitee:{
    paged:false,
    endpoint:s=>`https://${s.instance}/api/offers/`,
    hosts:s=>[s.instance],
    parse(body){
      const offers=obj(json(body)).offers;
      if(!Array.isArray(offers)||offers.length>20000)throw new Error("Missing/oversized offers array; no removals inferred");
      return{items:offers,total:offers.length,next:false};
    },
    normalize(item){
      const row=obj(item);
      if(row.status!==undefined&&row.status!=="published")return null;
      const locations=Array.isArray(row.locations)?row.locations.map(obj):[];
      const codes=unique([...locations.map(l=>text(l.country_code,2).toUpperCase()),text(row.country_code,2).toUpperCase()]).filter(c=>/^[A-Z]{2}$/.test(c));
      const labels=unique(locations.map(l=>join([text(l.city,120),text(l.country,120)])));
      const location=text(row.location,500)||labels.join("; ")||(row.remote===true?"Remote":"")||null;
      return{post_id:positiveId(row.id),title:text(row.title,240),location:labels.length>1?labels.join("; "):location,url:String(row.careers_url),updated_at:isoDate(row.updated_at)??isoDate(row.published_at),countries:codes.length?codes:null};
    },
  },
  workable:{
    paged:false,
    endpoint:s=>`https://apply.workable.com/api/v1/widget/accounts/${s.slug}`,
    hosts:()=>["apply.workable.com"],
    parse(body){
      const jobs=obj(json(body)).jobs;
      if(!Array.isArray(jobs)||jobs.length>20000)throw new Error("Missing/oversized jobs array; no removals inferred");
      // The widget repeats a post once per location; merge them into one record per shortcode.
      const merged=new Map<string,Record<string,unknown>>(),order:unknown[]=[];
      for(const item of jobs){
        const row=obj(item),key=typeof row.shortcode==="string"?row.shortcode:null;
        if(!key){order.push(row);continue;}
        const prior=merged.get(key);
        if(!prior){const copy={...row,locations:Array.isArray(row.locations)?[...row.locations]:[]};merged.set(key,copy);order.push(copy);continue;}
        if(text(prior.title,240)!==text(row.title,240))throw new Error("Repeated shortcode with differing title");
        (prior.locations as unknown[]).push(...(Array.isArray(row.locations)?row.locations:[]));
      }
      return{items:order,total:order.length,next:false};
    },
    normalize(item){
      const row=obj(item);
      const locations=(Array.isArray(row.locations)?row.locations:[]).map(obj).filter(l=>l.hidden!==true);
      const codes=unique(locations.map(l=>text(l.countryCode,2).toUpperCase())).filter(c=>/^[A-Z]{2}$/.test(c));
      const labels=unique(locations.map(l=>join([text(l.city,120),text(l.region,120),text(l.country,120)])));
      const fallback=join([text(row.city,120),text(row.state,120),text(row.country,120)]);
      const base=labels.join("; ")||fallback;
      const location=row.telecommuting===true?(base?`Remote - ${base}`:"Remote"):base||null;
      const topCode=countryFromName(text(row.country,120));
      const all=codes.length?codes:topCode?[topCode]:[];
      return{post_id:codeId(row.shortcode),title:text(row.title,240),location,url:String(row.url??row.shortlink),updated_at:isoDate(row.published_on)??isoDate(row.created_at),countries:all.length?all:null};
    },
  },
  teamtailor:{
    paged:true,
    endpoint:(s,page)=>`https://${s.instance}/jobs.rss?per_page=${TEAMTAILOR_PAGE_SIZE}&offset=${page*TEAMTAILOR_PAGE_SIZE}`,
    hosts:s=>[s.instance],
    parse(body){
      if(!/<rss[\s>]/i.test(body)||!/<channel[\s>]/i.test(body))throw new Error("Not an RSS job feed; no removals inferred");
      const items=tags(body,"item");
      return{items,total:null,next:items.length>=TEAMTAILOR_PAGE_SIZE};
    },
    normalize(item){
      if(typeof item!=="string")throw new Error("Invalid RSS item");
      const link=xmlText(tag(item,"link")),id=link.match(/\/jobs\/(\d{1,15})(?:-|$|\?)/)?.[1];
      const locations=tags(item,"tt:location").map(block=>({city:xmlText(tag(block,"tt:city")),country:xmlText(tag(block,"tt:country")),name:xmlText(tag(block,"tt:name"))}));
      const labels=unique(locations.map(l=>join([l.city||l.name,l.country])));
      const codes=unique(locations.map(l=>countryFromName(l.country)).filter((c):c is string=>!!c));
      const remote=xmlText(tag(item,"remoteStatus")).toLowerCase();
      const base=labels.join("; ");
      const location=remote==="fully"||remote==="remote"?(base?`Remote - ${base}`:"Remote"):base||null;
      return{post_id:id?Number(id):codeId(xmlText(tag(item,"guid")).replace(/[^A-Za-z0-9_-]/g,"").slice(0,64)),title:xmlText(tag(item,"title")).slice(0,240),location,url:link,updated_at:isoDate(xmlText(tag(item,"pubDate"))),countries:codes.length?codes:null};
    },
  },
  personio:{
    paged:false,
    endpoint:s=>`https://${s.instance}/xml?language=en`,
    hosts:s=>[s.instance],
    parse(body){
      if(!/<workzag-jobs[\s>]/i.test(body)&&!/<positions?[\s>]/i.test(body))throw new Error("Not a Personio job feed; no removals inferred");
      const items=tags(body,"position");
      return{items,total:items.length,next:false};
    },
    normalize(item,s){
      if(typeof item!=="string")throw new Error("Invalid XML position");
      const id=positiveId(xmlText(tag(item,"id")));
      const additional=tag(item,"additionalOffices");
      const offices=unique([xmlText(tag(item.replace(/<additionalOffices>[\s\S]*?<\/additionalOffices>/i,""),"office")),...(additional?tags(additional,"office").map(xmlText):[])]);
      return{post_id:id,title:xmlText(tag(item,"name")).slice(0,240),location:offices.join("; ")||null,url:`https://${s.instance}/job/${id}`,updated_at:isoDate(xmlText(tag(item,"createdAt"))),countries:null};
    },
  },
};

export function adapterFor(ats:Ats):Adapter{
  if(!ATS_PROVIDERS.includes(ats))throw new Error("Unsupported ATS");
  return ADAPTERS[ats];
}
export const sourceEndpoint=(s:SourceRegistration,page=0)=>adapterFor(s.ats).endpoint(s,page);
export const jobHosts=(s:SourceRegistration)=>[...adapterFor(s.ats).hosts(s),...s.approved_job_hosts];
/** Group feeds (e.g. Schibsted) link sister-brand boards, which are still Teamtailor-hosted pages. */
export function allowedJobHost(s:SourceRegistration,hostname:string){
  if(jobHosts(s).includes(hostname))return true;
  return s.ats==="teamtailor"&&/^[a-z0-9-]{1,63}\.teamtailor\.com$/.test(hostname);
}
/** Minimum spacing between requests to one provider; tenants of a provider share its rate limits. */
export const PROVIDER_GAP_MS:Record<Ats,number>={greenhouse:0,recruitee:1500,personio:1100,teamtailor:1100,workable:1100,official_html:2000};
