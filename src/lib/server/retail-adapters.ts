/** Exact public retail transports and minimal fact projections. No source body, description or contact is retained. */
import {parseDocument} from 'htmlparser2';
import type {OfficialListFact,OfficialListResult} from './official-list';

export type RetailAdapter='dm'|'lidl'|'rossmann';
export type RetailFact=OfficialListFact&{
 employer?:string;street?:string;postalCode?:string;contractType?:string;workHours?:string;entryLevel?:string;employmentArea?:string;
 expiresAt?:string|null;explicitWorkMode?:'onsite';postingId?:string;
};
export type RetailPage=Omit<OfficialListResult,'facts'>&{facts:RetailFact[]};
const DM='https://www.dm-jobs.de/api/job/search',LIDL='https://jobs.lidl.de/api/v1/search';
const ROSSMANN='https://jobs.rossmann.de/stellenanzeige/ausbildung-zum-verkaeufer-m-w-d-einzelhandelskaufmann-m-w-d-2027-am-standort-mannheim-25-172512.html';
const clean=(value:unknown,max=240)=>typeof value==='string'?value.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,max):'';
const record=(value:unknown):Record<string,any>=>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Retail object schema mismatch');return value as Record<string,any>;};
const integer=(value:unknown,max=100000)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=max;
function pageNumber(page:number){if(!Number.isSafeInteger(page)||page<1||page>10000)throw Error('Retail page must be 1..10000');return page;}
export function retailRequest(adapter:RetailAdapter,page:number):{url:string;method:'GET'}{
 pageNumber(page);
 if(adapter==='rossmann'){if(page!==1)throw Error('Only the known Rossmann post is in scope');return{url:ROSSMANN,method:'GET'};}
 if(adapter==='dm'){const url=new URL(DM);url.search=new URLSearchParams({q:'Mannheim',country:'de',perPage:'10',page:String(page)}).toString();return{url:url.href,method:'GET'};}
 if(adapter==='lidl'){const url=new URL(LIDL);url.search=new URLSearchParams({term:'Mannheim',general:JSON.stringify({page,resultsPerPage:10,sortField:'job_location',sortOrder:'asc'})}).toString();return{url:url.href,method:'GET'};}
 throw Error('Unsupported retail adapter');
}
function checkedPage(adapter:RetailAdapter,value:string){
 const url=new URL(value);if(url.username||url.password||url.port||url.hash)throw Error('Unapproved retail URL');
 if(adapter==='rossmann'){if(url.href!==ROSSMANN)throw Error('Only the known Rossmann URL is in scope');return{url,page:1};}
 let page:number;
 if(adapter==='dm'){
  if(url.origin+url.pathname!==DM||[...url.searchParams.keys()].some(k=>!['q','country','perPage','page'].includes(k)||url.searchParams.getAll(k).length!==1)||url.searchParams.get('q')!=='Mannheim'||url.searchParams.get('country')!=='de'||url.searchParams.get('perPage')!=='10'||!/^\d+$/.test(url.searchParams.get('page')??''))throw Error('Unapproved dm request');
  page=Number(url.searchParams.get('page'));
 }else{
  if(url.origin+url.pathname!==LIDL||[...url.searchParams.keys()].some(k=>!['term','general'].includes(k)||url.searchParams.getAll(k).length!==1)||url.searchParams.get('term')!=='Mannheim')throw Error('Unapproved Lidl request');
  const general=record(JSON.parse(url.searchParams.get('general')??'null'));
  if(Object.keys(general).length!==4||general.resultsPerPage!==10||general.sortField!=='job_location'||general.sortOrder!=='asc')throw Error('Unapproved Lidl pagination');page=general.page;
 }
 return{url,page:pageNumber(page)};
}
function category(title:string,sourceType=''){
 const value=title+' '+sourceType;
 if(/duale[snmr]?\s+stud(?:ium|ien)|dual[ -]stud/i.test(value))return'dual_study';
 if(/ausbildung|auszubild|abiturientenprogramm/i.test(value))return'apprenticeship';
 if(/praktik/i.test(value))return'internship';
 if(/werkstudent|studentenjob|studentische/i.test(value))return'student';
 return'employment';
}
function expiry(values:unknown[],now=Date.now()){
 const dates=values.filter(value=>value!==null&&value!==undefined&&value!=='').map(value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)||!Number.isFinite(Date.parse(value)))throw Error('Retail expiry schema mismatch');return value;
 }).sort((a,b)=>Date.parse(a)-Date.parse(b));
 const expiresAt=dates[0]??null;return{expiresAt,expired:expiresAt!==null&&Date.parse(expiresAt)<=now};
}
function roleUrl(adapter:'dm'|'lidl',value:unknown,id:string){
 if(typeof value!=='string'||value.length>1800)throw Error('Retail source link missing');
 const url=new URL(value,adapter==='dm'?'https://www.dm-jobs.de':'https://jobs.lidl.de');
 if(url.username||url.password||url.port||url.origin!==(adapter==='dm'?'https://www.dm-jobs.de':'https://jobs.lidl.de'))throw Error('Retail role host mismatch');
 const valid=adapter==='dm'?url.pathname.startsWith('/job/')&&url.pathname.endsWith('/'+id+'/'):url.pathname.startsWith('/jobs/')&&url.pathname.endsWith('-'+id);
 if(!valid)throw Error('Retail source identity/link mismatch');url.hash='';return url.href;
}
function factFields(fact:RetailFact){
 if(!/^\d{1,20}$/.test(fact.sourceId)||!fact.title||/[\w.+-]+@[\w.-]+/.test(fact.title+' '+fact.location+' '+(fact.employer??'')+' '+(fact.street??'')))throw Error('Invalid retail fact fields');
 if(/initiativbewerbung|talent\s*pool/i.test(fact.title))return null;return fact;
}
function finish(facts:RetailFact[],adapter:RetailAdapter,page:number,total:number,rawCount:number):RetailPage{
 const seen=new Map<string,RetailFact>();for(const fact of facts){if(seen.has(fact.sourceId))throw Error('Duplicate retail source identity within page');seen.set(fact.sourceId,fact);}
 const pages=Math.max(1,Math.ceil(total/10));if(page>pages)throw Error('Retail page is beyond the observed total');
 // A short or empty intermediate page must not be mistaken for a complete inventory.
 if(rawCount!==Math.max(0,Math.min(10,total-(page-1)*10)))throw Error('Retail page count disagrees with metadata');
 const complete=page===pages;return{facts:[...seen.values()],next:complete?null:retailRequest(adapter,page+1).url,complete};
}
function dm(body:Record<string,any>,page:number):RetailPage{
 if(!integer(body.count)||!integer(body.skip)||body.skip!==(page-1)*10||body.top!==10||!Array.isArray(body.jobs)||body.jobs.length>10)throw Error('dm pagination schema mismatch');
 const facts:RetailFact[]=[];
 for(const value of body.jobs){
  const row=record(value);if(typeof row.isActive!=='boolean')throw Error('dm activity schema mismatch');if(!row.isActive||row.isInternal===true||row.hasExternalPosting===false)continue;
  if(!Array.isArray(row.addresses)||!row.addresses.length)throw Error('dm row addresses missing');
  const addresses=row.addresses.map(record).map(address=>({city:clean(address.altCity)||clean(address.city),postalCode:clean(address.postalCode,20),street:clean(address.street,300),country:clean(address.country,10).toUpperCase()}));
  if(addresses.some(address=>address.city!=='Mannheim'||!/^68\d{3}$/.test(address.postalCode)||!['DEU','DE'].includes(address.country)))continue;
  const valid=expiry([row.validThrough,row.postEndDate]);if(valid.expired)continue;
  const id=clean(row.id,20),title=clean(row.title),employer=row.hiringOrganisation&&typeof row.hiringOrganisation==='object'?clean(row.hiringOrganisation.name,200):'';
  const postalCodes=[...new Set(addresses.map(address=>address.postalCode))],streets=[...new Set(addresses.map(address=>address.street).filter(Boolean))];
  const mode=clean(row.workPlaceType).toLowerCase();
  const fact=factFields({sourceId:id,title,sourceUrl:roleUrl('dm',row.link,id),location:postalCodes.length===1?`${postalCodes[0]} Mannheim`:'Mannheim',jobCategory:category(title,clean(row.jobType)),workMode:/hybrid/.test(mode)?'hybrid':'unknown',...(mode==='vor ort'?{explicitWorkMode:'onsite' as const}:{}),expiresAt:valid.expiresAt,...(employer?{employer}:{}),street:streets.join('; '),postalCode:postalCodes.join('; '),contractType:clean(row.jobType),workHours:clean(row.workHours)});
  if(fact)facts.push(fact);
 }
 return finish(facts,'dm',page,body.count,body.jobs.length);
}
function lidl(body:Record<string,any>,page:number):RetailPage{
 const meta=record(body.meta);if(!Array.isArray(body.jobs)||body.jobs.length>10||!integer(meta.totalCount)||!integer(meta.count,10)||meta.count!==body.jobs.length||meta.page!==page||meta.resultsPerPage!==10)throw Error('Lidl pagination schema mismatch');
 const facts:RetailFact[]=[];
 for(const value of body.jobs){
  const row=record(value),location=record(row.location);if(clean(location.city)!=='Mannheim'||clean(location.country).toUpperCase()!=='DE'||!/^68\d{3}$/.test(clean(location.zipCode)))continue;
  const valid=expiry([row.onlineUntil,row.closingDate]);if(valid.expired)continue;
  const id=clean(row.requisitionId,20),title=clean(row.title),employer=clean(row.company,200),postalCode=clean(location.zipCode,20);
  const fact=factFields({sourceId:id,title,sourceUrl:roleUrl('lidl',row.jobDetailUrl,id),location:`${postalCode} Mannheim`,jobCategory:category(title,clean(row.entryLevel)),workMode:'unknown',expiresAt:valid.expiresAt,...(employer?{employer}:{}),street:clean(location.address,300),postalCode,contractType:clean(row.contractType),entryLevel:clean(row.entryLevel),employmentArea:clean(row.employmentArea),postingId:clean(row.postingId,40)});
  if(fact)facts.push(fact);
 }
 return finish(facts,'lidl',page,meta.totalCount,body.jobs.length);
}
type Node={name?:string;data?:string;attribs?:Record<string,string>;children?:Node[]};
function rossmann(html:string):RetailPage{
 const document=parseDocument(html) as unknown as Node,stack=[document],postings:Record<string,any>[]=[];let nodes=0;
 while(stack.length){const node=stack.pop()!;if(++nodes>200000)throw Error('Rossmann DOM bound exceeded');
  if(node.name==='title'&&/access denied|just a moment|captcha/i.test((node.children??[]).map(child=>child.data??'').join('')))throw Error('Rossmann challenge');
  if(node.name==='script'&&node.attribs?.type==='application/ld+json'){
   let parsed:unknown;try{parsed=JSON.parse((node.children??[]).map(child=>child.data??'').join(''));}catch{throw Error('Rossmann structured facts unreadable');}
   const queue=Array.isArray(parsed)?[...parsed]:[parsed];let objects=0;while(queue.length){if(++objects>1000)throw Error('Rossmann structured bound exceeded');const value=record(queue.pop()),type=value['@type'];if(type==='JobPosting'||Array.isArray(type)&&type.includes('JobPosting'))postings.push(value);if(Array.isArray(value['@graph']))queue.push(...value['@graph']);}
  }stack.push(...(node.children??[]));
 }
 if(!postings.length)throw Error('Rossmann JobPosting missing');
 const facts:RetailFact[]=[];
 for(const row of postings){
  const identifier=record(row.identifier);if(String(identifier.value)!=='172512')throw Error('Unexpected Rossmann post identity');
  if(row.url&&new URL(row.url,ROSSMANN).href!==ROSSMANN)throw Error('Unexpected Rossmann canonical link');
  const places=Array.isArray(row.jobLocation)?row.jobLocation:[row.jobLocation];if(!places.length)throw Error('Rossmann job location missing');
  const addresses=places.map(value=>record(record(value).address)).map(address=>({city:clean(address.addressLocality),street:clean(address.streetAddress,300),postalCode:clean(address.postalCode,20),country:clean(address.addressCountry,10).toUpperCase()}));
  if(addresses.some(address=>address.country!=='DE'||!/^68\d{3}$/.test(address.postalCode)||address.city!=='Mannheim'&&address.city!==`Mannheim, ${address.street}`))continue;
  const valid=expiry([row.validThrough]);if(valid.expired)continue;
  const title=clean(row.title),employer=row.hiringOrganization&&typeof row.hiringOrganization==='object'?clean(row.hiringOrganization.name,200):clean(identifier.name,200),postalCodes=[...new Set(addresses.map(address=>address.postalCode))];
  const fact=factFields({sourceId:'172512',title,sourceUrl:ROSSMANN,location:postalCodes.length===1?`${postalCodes[0]} Mannheim`:'Mannheim',jobCategory:category(title),workMode:'unknown',expiresAt:valid.expiresAt,...(employer?{employer}:{}),street:[...new Set(addresses.map(address=>address.street).filter(Boolean))].join('; '),postalCode:postalCodes.join('; '),contractType:clean(row.employmentType)});
  if(fact)facts.push(fact);
 }
 if(facts.some(fact=>JSON.stringify(fact)!==JSON.stringify(facts[0])))throw Error('Conflicting Rossmann structured facts');
 return{facts:facts.length?[facts[0]]:[],next:null,complete:true};
}
export function parseRetailPage(adapter:RetailAdapter,bodyText:string,url:string):RetailPage{
 if(Buffer.byteLength(bodyText)>2097152)throw Error('Retail response exceeds two-MiB bound');const page=checkedPage(adapter,url).page;
 if(adapter==='rossmann')return rossmann(bodyText);
 return adapter==='dm'?dm(record(JSON.parse(bodyText)),page):lidl(record(JSON.parse(bodyText)),page);
}
