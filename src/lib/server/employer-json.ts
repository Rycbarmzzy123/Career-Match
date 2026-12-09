/** Minimal projections from three exact, advertised public JSON lists. No transport or prose retention. */
import type {OfficialFact} from './official-facts';
import type {OfficialListResult} from './official-list';
import {MANNHEIM_POSTAL_EVIDENCE,MANNHEIM_VERIFIED_POSTCODES} from '../mannheim-postal';

export type EmployerJsonAdapter='suedzucker'|'phoenix'|'osapiens';
export type EmployerJsonFact=OfficialFact&{postalCode?:string;rawState?:string;cityEvidenceUrl?:string;multiLocation?:boolean;locations?:{city:string;country:string;postalCode:string;streetAddress?:string}[]};
export type EmployerJsonResult=Omit<OfficialListResult,'facts'>&{
 facts:EmployerJsonFact[];multiCityFacts:EmployerJsonFact[];duplicates:number;excludedNonCity:number;excludedRemote:number;expired:number;
 excludedByRobots:{publicationId:string;openingId:string}[];
 excludedPools:{publicationId:string;openingId:string;reason:string}[];
 reviewedOngoing:{publicationId:string;openingId:string;reason:string}[];
};
export const OSAPIENS_EXCLUDED_IDS=[
 '1e5ec800-5d9b-4cbd-a3ae-5ebc724ce4d2','30dce658-36ef-44a7-8748-ef3e4627bc6b','e0771ec3-c293-4ff9-83fa-ea1249dc3c9a','980e01ad-6aab-41fa-9fc1-f8138edc20dd','458b8b19-19fe-41e0-9527-141bfdb6cc67',
 'd30df831-6c36-4b72-83e9-0ca435178127','f27e18c7-f887-4504-9bb5-291928927347','1fffedc1-8121-4ba5-854e-54d81a8a39fe','c2bf66c4-e3fc-43a0-b8d3-5eef6470bda7','333b4e2c-8871-4080-981e-ca0244ceb461',
 '02dbe541-1c7b-4af4-ae0b-700f1b021323','434ae872-82b1-4b57-b448-d4b6a5337b0f','6dfa0a36-399d-4824-8863-59cd034e7923','f26f9b68-76f3-4d7d-831b-2252fa162100','36cbee8a-6864-4682-b789-2066f7c96a99',
 'ed8e1cde-a77b-4aec-b0fe-9cbd924bb79b','82ce9a6b-651c-49b2-90e6-9870fd5da8d1','110013de-e428-4838-bec4-106f9b78a11c','fc7dd3d2-d3da-48c1-9d1b-4d62109e683e','df6c0c79-c435-4dea-b730-3e6592550c83',
 'dd21faa4-b877-4033-8bc9-68828c07badc','2034da0f-cbce-43e6-b2b4-f772a2558373','404e235e-7e00-4d02-9492-b30d1a60b977','a19d9ee2-0269-4f38-8a37-86a2e5cfdeb9','1b2b91e0-5b2c-4bb0-8b3c-fcb2433bcf59',
 'd0d7237f-832d-45d6-a701-0a62cd1e3813','52775850-192d-42aa-8916-7a020776ebd3','e2dd613a-708f-4b5c-aae4-15bef3cf5933','ea0961db-c3f9-43ea-bfe6-bc25da2f486b','a6e5b643-71ab-4c37-be39-571e2e42799a',
 '22a2684b-0ffa-4a8a-8938-1207145a485b','5886ec34-b3d8-4a1b-a7e5-6a94a70ad6e1','b3792ccf-3873-4076-81ca-d427dc173af9','5b7b6000-e488-4a33-b40b-84ed27fe156b','e9cfc6e9-8be4-4e9d-a1c4-1d6dc34f3387'
] as const;
const denied=new Set<string>(OSAPIENS_EXCLUDED_IDS);
const endpoints={suedzucker:'https://suedzucker-gruppe.dvinci-easy.com/jobPublication/list.json?fields=small',phoenix:'https://jobs.phoenixgroup.eu/portal/hp-germany/jobPublication/list.json',osapiens:'https://careers.osapiens.com/postings.json'} as const;
const clean=(v:unknown,max=240)=>typeof v==='string'?v.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,max):'';
function object(v:unknown):Record<string,any>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Employer JSON object mismatch');return v as Record<string,any>;}
function identity(v:unknown){const s=typeof v==='number'?String(v):clean(v,40);if(!/^\d{1,20}$/.test(s))throw Error('Employer opening/publication identity mismatch');return s;}
function category(title:string,contract:string){
 const value=title+' '+contract;
 if(/arbeitnehmerüberlassung|staffing/i.test(value))return'staffing';
 if(/duale[snmr]?\s+stud(?:ium|ien)|duales studium|dual[ -]stud/i.test(value))return'dual_study';
 if(/ausbildung|auszubild|apprentice/i.test(value))return'apprenticeship';
 if(/werkstudent|working student|studentische|studentenjob/i.test(value))return'student';
 if(/praktik|internship|\bintern\b/i.test(value))return'internship';
 return'employment';
}
function country(value:unknown):string{
 if(typeof value==='string'){const v=clean(value).toUpperCase();return['DE','DEU','GERMANY','DEUTSCHLAND'].includes(v)?'DE':v;}
 if(value&&typeof value==='object'){
  const r=value as Record<string,unknown>;
  for(const k of ['isoA2','isoName','isoCode','countryCode','code','id'])if(typeof r[k]==='string'&&/^[A-Za-z]{2,3}$/.test(r[k] as string))return country(r[k]);
  if(typeof r.name==='string')return country(r.name);
 }
 return'';
}
function expiry(v:unknown){if(v===null||v===undefined||v==='')return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Employer expiry mismatch');return v;}
function poolReason(title:string,type:unknown,description:unknown){
 if(['UNSOLICITED','TALENT_POOL','TALENTPOOL','POOL','INITIATIVE'].includes(clean(type).toUpperCase()))return'explicit_opening_type';
 if(/\b(?:initiativbewerbung|talent[ -]?pool|talent community|unsolicited application|expression of interest)\b/i.test(title)||/ehrenamt|freiwilligendienst|\b(?:FSJ|BFD)\b/i.test(title))return'explicit_non_vacancy_title';
 const prose=clean(description,100000).replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ');
 if(/\b(?:this (?:posting|advert(?:isement)?|role)|the following (?:posting|advert(?:isement)?))\b.{0,100}\b(?:not (?:an? )?(?:specific|current|open) (?:vacancy|position|role)|talent[ -]?pool)\b/i.test(prose))return'explicit_future_pool_statement';
 if(/\b(?:not (?:a|an) (?:specific|current|open) (?:vacancy|position)|no (?:specific|current|open) (?:vacancy|position))\b/i.test(prose))return'explicit_no_current_vacancy';
 return null;
}
function roleUrl(adapter:EmployerJsonAdapter,v:unknown,publicationId:string){
 if(typeof v!=='string'||v.length>1800)throw Error('Employer source URL missing');const u=new URL(v);
 if(u.origin!==new URL(endpoints[adapter]).origin||u.username||u.password||u.port)throw Error('Employer role URL host mismatch');
 const match=adapter==='osapiens'?/^\/(?:[a-z]{2}\/)?postings\/([a-f0-9-]{36})\/?$/i.exec(u.pathname):adapter==='phoenix'?/^\/[a-z]{2}\/p\/hp-germany\/jobs\/(\d+)\/[^/]+\/?$/i.exec(u.pathname):/^\/[a-z]{2}\/jobs\/(\d+)\/[^/]+\/?$/i.exec(u.pathname);
 if(!match||adapter!=='osapiens'&&match[1]!==publicationId)throw Error('Employer role URL identity mismatch');u.hash='';u.search='';return{url:u.href,uuid:adapter==='osapiens'?match[1].toLowerCase():null,language:u.pathname.split('/')[1]};
}
function assertFact(f:EmployerJsonFact){if(!f.title||!f.employer||/[\w.+-]+@[\w.-]+/.test(f.title+' '+f.employer+' '+(f.street??'')))throw Error('Invalid employer minimal fact');return f;}
type Choice={fact:EmployerJsonFact;language:string;publication:string;multi:boolean};
function prefer(a:Choice,b:Choice){const rank=(v:Choice)=>v.language==='de'?0:v.language==='en'?1:2;return rank(a)-rank(b)||a.publication.localeCompare(b.publication,'en',{numeric:true});}

export function parseEmployerJson(adapter:EmployerJsonAdapter,text:string,listUrl:string,now=Date.now()):EmployerJsonResult{
 if(new URL(listUrl).href!==endpoints[adapter])throw Error('Unapproved employer list URL');if(Buffer.byteLength(text)>2097152)throw Error('Employer JSON byte cap');
 const parsed=JSON.parse(text),rows=adapter==='osapiens'?object(parsed).data:parsed;
 if(!Array.isArray(rows)||rows.length>2000)throw Error('Employer JSON list schema mismatch');
 if(adapter==='osapiens'&&(parsed.links?.next||parsed.next||parsed.meta?.total&&parsed.meta.total>rows.length))throw Error('Unexpected employer JSON pagination');
 const result:EmployerJsonResult={facts:[],multiCityFacts:[],next:null,complete:true,duplicates:0,excludedNonCity:0,excludedRemote:0,expired:0,excludedByRobots:[],excludedPools:[],reviewedOngoing:[]};
 const choices=new Map<string,Choice>();
 for(const value of rows){
  const r=object(value),publication=identity(r.id),opening=adapter==='osapiens'?object(r.job):object(r.jobOpening),id=identity(opening.id),title=clean(adapter==='osapiens'?r.title:r.position);
  const role=roleUrl(adapter,adapter==='osapiens'?r.url:r.jobPublicationURL,publication);
  if(role.uuid&&denied.has(role.uuid)){result.excludedByRobots.push({publicationId:publication,openingId:id});continue;}
  const pool=poolReason(title,opening.type,adapter==='osapiens'?r.description:r.introduction);
  if(pool){result.excludedPools.push({publicationId:publication,openingId:id,reason:pool});continue;}
  const expiresAt=expiry(adapter==='osapiens'?r.deadline_at:r.endDate);if(expiresAt&&Date.parse(expiresAt)<=now){result.expired++;continue;}
  let fact:EmployerJsonFact,multi=false;
  if(adapter==='osapiens'){
   const location=object(r.location),city=clean(location.city),postal=clean(location.postal_code),state=clean(location.province),mode=clean(r.workplace_type).toLowerCase();
   if(mode==='remote'){result.excludedRemote++;continue;}
   // The feed has no country field. Use the separately reviewed exact Mannheim postal witness,
   // together with the explicit city and German state; never infer DE from a 68xxx prefix alone.
   if(city!=='Mannheim'||!MANNHEIM_VERIFIED_POSTCODES.includes(postal as typeof MANNHEIM_VERIFIED_POSTCODES[number])||!/^Baden-(?:Württemberg|Wuerttemberg)$/i.test(state)){result.excludedNonCity++;continue;}
   if(country(location.country)&&country(location.country)!=='DE'){result.excludedNonCity++;continue;}
   const contract=clean(r.employment_type_text??r.employment_type),street=clean(location.street_address,300);
   fact={sourceId:id,postingId:publication,title,sourceUrl:role.url,location:`${postal} Mannheim`,jobCategory:category(title,contract),workMode:mode==='hybrid'?'hybrid':'unknown',...(mode==='onsite'||mode==='on_site'?{explicitWorkMode:'onsite' as const}:{}),employer:'osapiens',street,postalCode:postal,rawState:state,cityEvidenceUrl:MANNHEIM_POSTAL_EVIDENCE,contractType:contract,department:clean(opening.department?.name)||undefined,expiresAt};
   if(clean(opening.requisition_id).toLowerCase()==='funnel')result.reviewedOngoing.push({publicationId:publication,openingId:id,reason:'Source requisition says Funnel; no explicit non-vacancy statement detected'});
  }else{
   if(!Array.isArray(opening.locations)||opening.locations.length>100)throw Error('Employer structured locations missing');
   const locations=opening.locations.map((v:unknown)=>{const l=object(v),a=l.address===null||l.address===undefined?{}:object(l.address);return{city:clean(a.city),country:country(a.country??l.country),postalCode:clean(a.zipCode),streetAddress:clean(a.address2??a.streetAddress,300)};});
   const cityLocations=locations.filter(l=>l.city==='Mannheim'&&l.country==='DE'&&/^\d{5}$/.test(l.postalCode));
   if(!cityLocations.length){result.excludedNonCity++;continue;}
   multi=locations.some(l=>l.city!=='Mannheim'||l.country!=='DE'||!/^\d{5}$/.test(l.postalCode));
   const first=cityLocations[0],contract=clean(opening.contractPeriod?.name),employer=clean(opening.company?.name,160);
   fact={sourceId:id,postingId:publication,title,sourceUrl:role.url,location:multi?[...new Set(locations.map(l=>l.city||'Country-wide'))].join('; '):`${first.postalCode} Mannheim`,jobCategory:category(title,contract),workMode:'unknown',employer,street:[...new Set(cityLocations.map(l=>l.streetAddress).filter(Boolean))].join('; '),postalCode:first.postalCode,contractType:contract||undefined,department:clean(opening.department)||undefined,expiresAt,locations,multiLocation:multi};
  }
  assertFact(fact);const choice={fact,language:clean(r.language)||role.language,publication,multi},previous=choices.get(id);
  if(previous){result.duplicates++;const left=JSON.stringify(previous.fact.locations??previous.fact.location),right=JSON.stringify(fact.locations??fact.location);if(left!==right||previous.multi!==multi)throw Error('Conflicting opening locations across publications');if(prefer(choice,previous)<0)choices.set(id,choice);}else choices.set(id,choice);
 }
 for(const choice of choices.values())(choice.multi?result.multiCityFacts:result.facts).push(choice.fact);
 result.facts.sort((a,b)=>a.sourceId.localeCompare(b.sourceId,'en',{numeric:true}));result.multiCityFacts.sort((a,b)=>a.sourceId.localeCompare(b.sourceId,'en',{numeric:true}));
 return result;
}
