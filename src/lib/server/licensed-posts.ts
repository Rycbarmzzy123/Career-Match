/** Licensed aggregate feed projection. No prose, contact details or applicant data are retained. */
import {createHash} from 'node:crypto';
import type {LicensedProvider,PublicFeedProvider,PublicJob,WorkMode} from '../public-jobs';
import {MARKET_COUNTRIES,locationCountries} from '../market-geography';
import {classifyLocation} from '../city-density';
import {matchMetroPlaces} from '../metro-places';
import {PILOTS} from '../pilot-cities';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,32);
const clean=(v:unknown,max=240)=>typeof v==='string'?v.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,max):'';
export function safeFeedUrl(v:unknown){if(typeof v!=='string'||v.length>1800)return null;try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?v:null;}catch{return null;}}
const markets=new Set(MARKET_COUNTRIES.map(c=>c.code));
const offsets:Record<string,number[]>={AT:[1],BE:[1],BG:[2],HR:[1],CY:[2],CZ:[1],DK:[1],EE:[2],FI:[2],FR:[1],DE:[1],GR:[2],HU:[1],IE:[0],IT:[1],LV:[2],LT:[2],LU:[1],MT:[1],NL:[1],PL:[1],PT:[0,-1],RO:[2],SK:[1],SI:[1],ES:[1,0],SE:[1],GB:[0]};
const zone=(v:unknown)=>typeof v==='number'?v:typeof v==='string'&&/^(?:UTC)?[+-]?\d{1,2}(?::00)?$/.test(v)?Number(v.replace('UTC','').replace(':00','')):NaN;
export function himalayasCountries(row:Record<string,unknown>){
 if(!Array.isArray(row.locationRestrictions)||!Array.isArray(row.timezoneRestrictions))return[];
 const zones=row.timezoneRestrictions.map(zone).filter(Number.isFinite),named=row.locationRestrictions.flatMap(n=>{if(typeof n!=='string')return[];return markets.has(n.toUpperCase())?[n.toUpperCase()]:locationCountries(n).countries;});
 return [...markets].filter(c=>(row.locationRestrictions as unknown[]).length===0||named.includes(c)).filter(c=>offsets[c]?.some(z=>zones.includes(z)));
}
const iso=(v:unknown)=>{const n=typeof v==='number'?v*1000:typeof v==='string'?Date.parse(v):NaN;return Number.isFinite(n)?new Date(n).toISOString():null;};
export type LicensedJob=PublicJob&{source:PublicFeedProvider;work_mode:WorkMode;source_credit_url:string;source_credit_name:string;expires_at:string|null;freshness_basis_at?:string;provenance:{provider:LicensedProvider;post_id:string;credit_url:string}[]};
export function feedLocationCountries(location:string|null,country?:string){
 const proof=locationCountries(location);if(proof.countries.length||proof.outside)return proof.countries;
 const hits=matchMetroPlaces(location,country?[country]:[]).filter(h=>PILOTS.some(p=>p.metro===h.metro));
 const found=[...new Set(hits.map(h=>PILOTS.find(p=>p.metro===h.metro)!.country))];return found.length===1?found:[];
}
const COUNTRY_NAMES:Record<string,string>={GB:'United Kingdom',UK:'United Kingdom',US:'United States',IE:'Ireland',DE:'Germany',CA:'Canada',AU:'Australia',IN:'India',FR:'France',NL:'Netherlands',ES:'Spain'};
/** Adds the provider's structured country to the free-text location when the text does not already name it. */
const withCountry=(text:string,code:unknown)=>{const c=typeof code==='string'?(COUNTRY_NAMES[code.toUpperCase()]??clean(code,60)):'';return c&&text&&!text.toLowerCase().includes(c.toLowerCase())?`${text}, ${c}`:text||c;};
const NOT_A_VACANCY=/talent (pool|community|network)|general (application|interest)|future opportunit|speculative|open application|initiativbewerbung/i;
const labels=(...v:unknown[])=>[...new Set(v.map(x=>clean(x,60)).filter(x=>x&&!/[\w.+-]+@[\w.-]+/.test(x)))].slice(0,8);
const modeOf=(v:unknown)=>{const s=clean(v,30).toLowerCase().replace(/[^a-z]/g,'');return s==='remote'?'remote':s==='hybrid'?'hybrid':s==='onsite'||s==='inoffice'?'onsite':'unknown';};
export function projectLicensed(provider:LicensedProvider,raw:unknown,checked=new Date().toISOString(),country?:string,sourceId=`licensed:${provider}:global`,boardLabel?:string):LicensedJob|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Feed row must be an object');const r=raw as Record<string,unknown>;
 let id='',title='',company='',location:string|null=null,url:string|null=null,countries:string[]=[],mode:WorkMode='unknown',updated:string|null=null,expires:string|null=null,credit='',departments:string[]=[];
 if(provider==='himalayas'){
  id=clean(r.guid,1000);title=clean(r.title);company=clean(r.companyName,160);url=safeFeedUrl(r.applicationLink);countries=himalayasCountries(r);mode='remote';location='Remote';updated=iso(r.pubDate);expires=iso(r.expiryDate);credit=safeFeedUrl(r.guid)?.startsWith('https://himalayas.app/')?String(r.guid):'https://himalayas.app';
 }else if(provider==='arbeitnow'){
  id=clean(r.slug);title=clean(r.title);company=clean(r.company_name,160);location=clean(r.location,500)||null;url=safeFeedUrl(r.url);countries=feedLocationCountries(location,country);mode=r.remote===true?'remote':r.remote===false?'non_remote':'unknown';updated=iso(r.created_at);credit='https://www.arbeitnow.com';
  // Reviewed field whitelist allows job_types and source tags: short labels only, used for matching.
  departments=[...new Set([r.tags,r.job_types].flatMap(v=>Array.isArray(v)?v:[]).map(v=>clean(v,60)).filter(v=>v&&!/[\w.+-]+@[\w.-]+/.test(v)))].slice(0,8);
 }else if(provider==='greenhouse'){
  // Greenhouse public Job Board list (content=false): minimal facts only, local discovery-reviewed boards.
  const board=sourceId.replace(/^greenhouse:board:/,'');
  id=String(r.id??'');title=clean(r.title);company=clean(r.company_name,160);location=clean((r.location as Record<string,unknown>)?.name,500)||null;url=safeFeedUrl(r.absolute_url);countries=feedLocationCountries(location,country);updated=iso(r.updated_at);credit=`https://job-boards.greenhouse.io/${board}`;
  const where=(location??'').toLowerCase();mode=/\bremote\b/.test(where)?'remote':/\bhybrid\b/.test(where)?'hybrid':'unknown';
  // Not a current vacancy: missing requisition id, talent pools and general applications.
  if(r.internal_job_id==null||NOT_A_VACANCY.test(title))return null;
 }else if(provider==='lever'||provider==='ashby'){
  // Lever Postings API / Ashby Public Job Posting API: titles, places, links and short category labels only.
  // Both always send descriptions; they are never read into the projection.
  const board=sourceId.replace(/^(lever|ashby):board:/,'');company=clean(boardLabel,160);
  if(provider==='lever'){
   const c=(r.categories??{}) as Record<string,unknown>;
   id=clean(r.id,100);title=clean(r.text);location=withCountry(clean(c.location,500),r.country)||null;url=safeFeedUrl(r.hostedUrl);
   updated=typeof r.createdAt==='number'?new Date(r.createdAt).toISOString():null;mode=modeOf(r.workplaceType);departments=labels(c.department,c.team,c.commitment);
   credit=`https://jobs.${url?.startsWith('https://jobs.eu.lever.co/')?'eu.':''}lever.co/${board}`;
  }else{
   if(r.isListed===false)return null;
   const address=((r.address as Record<string,unknown>)?.postalAddress??{}) as Record<string,unknown>;
   id=clean(r.id,100);title=clean(r.title);location=withCountry(clean(r.location,500),address.addressCountry)||null;url=safeFeedUrl(r.jobUrl);
   updated=iso(r.publishedAt);mode=r.isRemote===true&&modeOf(r.workplaceType)==='unknown'?'remote':modeOf(r.workplaceType);departments=labels(r.department,r.team,r.employmentType);
   credit=`https://jobs.ashbyhq.com/${board}`;
  }
  countries=feedLocationCountries(location,country);
  if(NOT_A_VACANCY.test(title))return null;
 }else if(provider==='jooble'){
  id=clean(String(r.id??''));title=clean(r.title);company=clean(r.company,160);location=clean(r.location,500)||null;url=safeFeedUrl(r.link);countries=country&&markets.has(country)?[country]:[];updated=iso(r.updated);credit='https://'+(country==='DE'?'de':country==='FI'?'fi':'uk')+'.jooble.org';
 }else if(provider==='reed'){
  id=String(r.jobId??'');title=clean(r.jobTitle);company=clean(r.employerName,160);location=clean(r.locationName,500)||null;url=safeFeedUrl(r.jobUrl);countries=['GB'];credit='https://www.reed.co.uk';
 }else{
  id=String(r.id??'');title=clean(r.title);company=clean((r.company as Record<string,unknown>)?.display_name,160);location=clean((r.location as Record<string,unknown>)?.display_name,500)||null;url=safeFeedUrl(r.redirect_url);countries=country&&markets.has(country)?[country]:[];updated=iso(r.created);credit='https://www.adzuna.com';
 }
 if(!id||!title||!company||!url||/[\w.+-]+@[\w.-]+/.test(title+' '+company+' '+location))return null;
 if(expires&&Date.parse(expires)<=Date.parse(checked))return null;
 if(mode==='unknown'){
  const explicit=clean(r.work_mode??r.workMode).toLowerCase();mode=explicit==='remote'?'remote':explicit==='hybrid'?'hybrid':['onsite','on-site'].includes(explicit)?'onsite':'unknown';
 }
 // A country-specific feed's explicit contradictory location must not leak into another country's city.
 const proof=locationCountries(location);if(mode!=='remote'&&(proof.outside||proof.countries.length&&countries.length&&!proof.countries.some(c=>countries.includes(c))))return null;
 const group=mode==='remote'?{kind:'remote' as const,city:null}:classifyLocation(location),key=hash(id);
 return{job_id:`licensed:${provider}:${hash(sourceId+'|'+id)}`,source_id:sourceId,employer_id:'employer:'+hash(company.toLowerCase()),source:provider,source_url:url,board_token:'global',post_id:id,company,title,location,fetched_at:checked,validated_at:checked,updated_at:updated,departments,jd:'',availability:'current',countries,country_status:countries.length?'in_scope':'unknown',mapped_city_id:null,city_label:group.city,location_kind:group.kind,feature_status:'metadata_only',work_mode:mode,expires_at:expires,source_credit_url:credit,source_credit_name:provider==='greenhouse'||provider==='lever'||provider==='ashby'?`${company} · ${{greenhouse:'Greenhouse',lever:'Lever',ashby:'Ashby'}[provider]}`:{himalayas:'Himalayas',arbeitnow:'Arbeitnow',jooble:'Jooble',reed:'Reed',adzuna:'Adzuna'}[provider],provenance:[{provider,post_id:id,credit_url:credit}]};
}
export function dedupeLicensed(rows:LicensedJob[]){
 const byId=new Map<string,LicensedJob>(),byUrl=new Map<string,LicensedJob>(),byProviderId=new Map<string,LicensedJob>();let duplicates=0;
 for(const row of rows){
  if(byId.has(row.job_id)){duplicates++;continue;}
  const u=new URL(row.source_url);for(const k of [...u.searchParams.keys()])if(/^(utm_|ref$|source$)/i.test(k))u.searchParams.delete(k);
  const providerKey=(row.source==='official_html'?row.source_id:row.source)+'|'+String(row.post_id),key=u.pathname.length>2?`${u.href}|${row.company.toLowerCase()}|${row.title.toLowerCase()}`:row.job_id,prior=byProviderId.get(providerKey)??byUrl.get(key);
  if(prior){duplicates++;prior.provenance.push(...row.provenance);if(prior.work_mode!==row.work_mode)prior.work_mode='unknown';if(row.source==='himalayas'){prior.source=row.source;prior.source_url=row.source_url;prior.source_credit_url=row.source_credit_url;prior.source_credit_name=row.source_credit_name;}continue;}
  const copy={...row,provenance:[...row.provenance]};byId.set(row.job_id,copy);byUrl.set(key,copy);byProviderId.set(providerKey,copy);
 }
 return{jobs:[...byId.values()],duplicates};
}
