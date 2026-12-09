/** Exact anonymous employer-list requests. Public listing identifiers never authorize application routes. */
import type {OfficialFact} from './official-facts';
import type {OfficialListResult} from './official-list';

export type StructuredEmployerAdapter='daimler-truck'|'th-mannheim-bite'|'dhbw-mannheim-bite';
export type StructuredEmployerRequest={url:string;method:'GET'|'POST';body?:string;offset:number;pageSize:number};
type LocationFact={city:string;postalCode:string;streetAddress:string;country:string};
export type StructuredEmployerFact=OfficialFact&{postalCode:string;locations:LocationFact[];datePosted:string|null;modifiedAt?:string|null;rawWorkplaceCode?:string};
export type StructuredEmployerResult=Omit<OfficialListResult,'facts'>&{facts:StructuredEmployerFact[];nextOffset:number|null;multiLocationFacts:StructuredEmployerFact[];excluded:{sourceId:string;reason:string}[];diagnostic?:{code:'AMBIGUOUS_DAIMLER_COUNTS';count:number;countAll:number;returned:number}};

export const STRUCTURED_EMPLOYER_SPECS={
 'daimler-truck':{endpoint:'https://global-jobboard-api-jobsearch.daimlertruck.com/search/',jobOrigin:'https://jobsearch.daimlertruck.com',creditUrl:'https://jobsearch.daimlertruck.com/index.php?ac=search_result&search_criterion_cityname%5B%5D=933'},
 'th-mannheim-bite':{endpoint:'https://jobs.b-ite.com/api/v1/postings/search',jobOrigin:'https://karriere.hs-mannheim.de',creditUrl:'https://www.hs-mannheim.de/stellenangebote.html'},
 'dhbw-mannheim-bite':{endpoint:'https://jobs.b-ite.com/api/v1/postings/search',jobOrigin:'https://www.jobs-dhbw.de',creditUrl:'https://www.dhbw.de/die-dhbw/stellenangebote?standort=06_mannheim'}
} as const;

/** These identifiers are embedded in the respective official public listing configurations. */
const publicListingKeys={'th-mannheim-bite':'f900fdb83ec5c87668f997bd547cb9f9d9fec62c','dhbw-mannheim-bite':'9320a6d739589f13728ddc4911aae2e0d28acf42'} as const;
const daimlerFields=['ID','PositionTitle','PositionShortURI','PositionLocation.CountryName','PositionLocation.CityName','PositionLocation.PostalCode','PositionLocation.StreetName','PositionLocation.BuildingNumber','JobCategory.Name','PublicationStartDate','ParentOrganizationName','CareerLevel.Name','CareerLevelExternal'];
const mannheimPostcodes=new Set(['68159','68161','68163','68165','68167','68169','68199','68219','68229','68239','68259','68305','68307','68309']);
const clean=(v:unknown,max=500)=>typeof v==='string'?v.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,max):'';
const record=(v:unknown):Record<string,any>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Structured employer object schema');return v as Record<string,any>;};
const strings=(v:unknown)=>Array.isArray(v)?v.map(x=>typeof x==='string'?clean(x):clean(record(x).Name)).filter(Boolean):[];
const date=(v:unknown)=>{if(v===undefined||v===null||v==='')return null;const value=clean(v);if(!Number.isFinite(Date.parse(value)))throw Error('Structured employer date schema');return value;};
const remote=(r:Record<string,any>)=>r.remote===true||[r.workMode,r.workplaceType,r.jobLocationType].some(v=>typeof v==='string'&&/^(?:remote|telecommute|home[ -]?office only)$/i.test(v.trim()));
const pool=(title:string)=>/\b(?:talent[ -]?pool|unsolicited|job[ -]?alert)\b|initiativbewerbung|spontanbewerbung|allgemeine bewerbung/i.test(title);
function jobCategory(title:string,extra:string){
 const value=title+' '+extra;
 if(/arbeitnehmerüberlassung|zeitarbeit|staffing|temporary agency/i.test(value))return'staffing';
 if(/duale[snmr]?\s+(?:studium|student)|dual[ -]stud/i.test(value))return'dual_study';
 if(/ausbildung|auszubild|apprentice|abiturientenprogramm/i.test(value))return'apprenticeship';
 if(/praktik|internship/i.test(value))return'internship';
 if(/werkstudent|studentenjob|studentische|working[ -]student/i.test(value))return'student';
 return'employment';
}

export function structuredEmployerRequest(adapter:StructuredEmployerAdapter,offset=0):StructuredEmployerRequest{
 const spec=STRUCTURED_EMPLOYER_SPECS[adapter];if(!spec||!Number.isSafeInteger(offset)||offset<0||offset>50000)throw Error('Invalid structured employer cursor');
 const pageSize=adapter==='daimler-truck'?50:1000;if(offset%pageSize!==0)throw Error('Invalid structured employer page boundary');
 if(adapter==='daimler-truck'){
  const data={LanguageCode:'DE',SearchParameters:{FirstItem:offset+1,CountItem:pageSize,Sort:[{Criterion:'PublicationStartDate',Direction:'DESC'}],MatchedObjectDescriptor:[...daimlerFields]},SearchCriteria:[{CriterionName:'PositionLocation.City',CriterionValue:['933']}]};
  const url=new URL(spec.endpoint);url.searchParams.set('data',JSON.stringify(data));return{url:url.href,method:'GET',offset,pageSize};
 }
 const data={key:publicListingKeys[adapter],channel:0,locale:'de',sort:{by:'endsOn',order:adapter==='th-mannheim-bite'?'asc':'desc'},page:{num:pageSize,...(offset?{offset}:{})},...(adapter==='dhbw-mannheim-bite'?{filter:{'custom.standort':{in:['06_mannheim']}}}:{}),origin:spec.creditUrl};
 return{url:spec.endpoint,method:'POST',body:JSON.stringify(data),offset,pageSize};
}

function checkedRequest(adapter:StructuredEmployerAdapter,request:StructuredEmployerRequest){
 const expected=structuredEmployerRequest(adapter,request.offset);
 if(request.url!==expected.url||request.method!==expected.method||request.body!==expected.body||request.pageSize!==expected.pageSize)throw Error('Unapproved structured employer request');
}
function roleUrl(adapter:StructuredEmployerAdapter,value:unknown,id:string){
 const spec=STRUCTURED_EMPLOYER_SPECS[adapter],url=new URL(clean(value,1800),spec.jobOrigin);
 if(url.origin!==spec.jobOrigin||url.username||url.password||url.port)throw Error('Structured employer role host mismatch');
 url.hash='';
 if(adapter==='daimler-truck'){
  if(url.pathname!=='/index.php'||url.searchParams.get('ac')!=='jobad'||url.searchParams.get('id')!==id)throw Error('Daimler role identity mismatch');
  url.search=new URLSearchParams({ac:'jobad',id}).toString();
 }else{
  if(!/^\/jobposting\/[a-f0-9]{32,64}$/i.test(url.pathname))throw Error('B-ite role identity mismatch');
  // API id is the opening/post root; the advertised role URL additionally has a locale suffix.
  const postingId=url.pathname.split('/').at(-1)!;if(postingId!==id&&postingId!==id+'0')throw Error('B-ite opening/publication mismatch');
  url.search='';
 }
 return url;
}
const cityLocation=(locations:LocationFact[])=>locations.length>0&&locations.every(l=>l.city==='Mannheim'&&l.country==='DE'&&mannheimPostcodes.has(l.postalCode));
function summaryLocation(locations:LocationFact[]){return [...new Set(locations.map(l=>`${l.postalCode} ${l.city}`))].join(' | ');}
function put(target:Map<string,StructuredEmployerFact>,fact:StructuredEmployerFact){
 if(!fact.title||!fact.employer||/[\w.+-]+@[\w.-]+/.test(fact.title+' '+fact.employer+' '+fact.street))throw Error('Invalid structured employer facts');
 const previous=target.get(fact.sourceId);if(previous&&JSON.stringify(previous)!==JSON.stringify(fact))throw Error('Conflicting structured employer identity');target.set(fact.sourceId,fact);
}

/** Parser output is a whitelist of minimal facts; source prose, contacts and apply URLs are never copied. */
export function parseStructuredEmployerPage(adapter:StructuredEmployerAdapter,text:string,request:StructuredEmployerRequest):StructuredEmployerResult{
 checkedRequest(adapter,request);if(Buffer.byteLength(text)>2097152)throw Error('Structured employer response exceeds two-MiB cap');
 const body=record(JSON.parse(text)),facts=new Map<string,StructuredEmployerFact>(),multi=new Map<string,StructuredEmployerFact>(),excluded:StructuredEmployerResult['excluded']=[];
 let rows:unknown[],total:number,ambiguous:StructuredEmployerResult['diagnostic'];
 if(adapter==='daimler-truck'){
  const result=record(body.SearchResult);if(result.UserArea&&record(result.UserArea).ExecutionError!==0)throw Error('Daimler search execution error');
  rows=result.SearchResultItems;total=result.SearchResultCountAll;
  if(!Number.isSafeInteger(result.SearchResultCount)||result.SearchResultCount<0||!Number.isSafeInteger(total)||total<0)throw Error('Daimler count schema');
  // A short city-filtered page and a larger second count may describe global
  // inventory. Retain proven row facts but never follow that ambiguity globally.
  if(Array.isArray(rows)&&rows.length<request.pageSize&&request.offset+rows.length<total)ambiguous={code:'AMBIGUOUS_DAIMLER_COUNTS',count:result.SearchResultCount,countAll:total,returned:rows.length};
 }else{rows=body.jobPostings;const page=record(body.page);total=page.total;if(page.offset!==request.offset)throw Error('B-ite pagination offset mismatch');}
 if(!Array.isArray(rows)||!Number.isSafeInteger(total)||total<0||total>50000||rows.length>request.pageSize||request.offset+rows.length>total||!ambiguous&&rows.length!==Math.min(request.pageSize,Math.max(0,total-request.offset)))throw Error('Structured employer pagination count mismatch');
 for(const raw of rows){
  const row=record(raw);let id:string,title:string,employer:string,url:URL,locations:LocationFact[],categories:string[],levels:string[],posted:string|null,modified:string|null=null,expires:string|null=null,contract='',department='',workplace:string|undefined;
  if(adapter==='daimler-truck'){
   const descriptor=record(row.MatchedObjectDescriptor);id=clean(descriptor.ID,160);if(!/^\d+$/.test(id))throw Error('Daimler opening identity schema');
   title=clean(descriptor.PositionTitle,240);employer=clean(descriptor.ParentOrganizationName,160);url=roleUrl(adapter,descriptor.PositionShortURI,id);
   if(!Array.isArray(descriptor.PositionLocation)||!descriptor.PositionLocation.length)throw Error('Daimler locations schema');
   locations=descriptor.PositionLocation.map((rawLocation:unknown)=>{const l=record(rawLocation);const country=clean(l.CountryName);return{city:clean(l.CityName),postalCode:clean(l.PostalCode),streetAddress:clean([clean(l.StreetName),clean(l.BuildingNumber)].filter(Boolean).join(' ')),country:/^(?:Deutschland|Germany|DE)$/i.test(country)?'DE':country};});
   categories=strings(descriptor.JobCategory);levels=[...strings(descriptor.CareerLevel),...strings(descriptor.CareerLevelExternal)];posted=date(descriptor.PublicationStartDate);
   // Stop rather than following a city-filter failure into a global inventory download.
   if(!locations.some(l=>l.city==='Mannheim'&&l.country==='DE'))throw Error('Daimler city933 filter not honored');
   if(remote(descriptor)){excluded.push({sourceId:id,reason:'explicit_remote'});continue;}
  }else{
   id=clean(row.id,160);if(!/^[a-f0-9]{32,64}$/i.test(id))throw Error('B-ite opening identity schema');
   title=clean(row.title,240);employer=clean(record(row.employer).name,160);url=roleUrl(adapter,row.url,id);const address=record(row.address),country=clean(address.country);
   locations=[{city:clean(address.city),postalCode:clean(address.postCode),streetAddress:clean([clean(address.street),clean(address.houseNumber)].filter(Boolean).join(' ')),country:/^(?:de|deu|Deutschland|Germany)$/i.test(country)?'DE':country}];
   const custom=record(row.custom??{});workplace=clean(custom.standort)||undefined;
   if(adapter==='dhbw-mannheim-bite'&&workplace!=='06_mannheim')throw Error('DHBW Mannheim filter not honored');
   const categoryKey=adapter==='th-mannheim-bite'?'custom.zuordnung':'custom.api_kategorie',categoryCode=clean(custom.zuordnung??custom.api_kategorie),options=body.fields?.[categoryKey]?.options;
   const categoryLabel=Array.isArray(options)?clean(options.find((v:any)=>v.value===categoryCode)?.label):'';
   categories=[categoryLabel||categoryCode].filter(Boolean);department=clean(custom.orga??custom.bereich_niwi);levels=[];contract=strings(row.employmentType).join(', ');posted=date(row.activatedOn??row.createdOn);modified=date(row.modifiedOn);expires=date(row.endsOn);
   if(expires&&Date.parse(expires)<=Date.now()){excluded.push({sourceId:id,reason:'declared_expiry'});continue;}
   if(remote(row)){excluded.push({sourceId:id,reason:'explicit_remote'});continue;}
  }
  if(pool(title)){excluded.push({sourceId:id,reason:'explicit_unsolicited_or_pool'});continue;}
  const fact:StructuredEmployerFact={sourceId:id,title,sourceUrl:url.href,location:summaryLocation(locations),jobCategory:jobCategory(title,[...categories,...levels].join(' ')),workMode:'unknown',employer,street:[...new Set(locations.map(l=>l.streetAddress).filter(Boolean))].join('; '),postingId:adapter==='daimler-truck'?id:url.pathname.split('/').at(-1),contractType:contract||undefined,department:department||undefined,entryLevel:levels.join(', ')||undefined,employmentArea:categories.join(', ')||undefined,expiresAt:expires,postalCode:locations[0]?.postalCode??'',locations,datePosted:posted,modifiedAt:modified,...(workplace?{rawWorkplaceCode:workplace}:{})};
  if(cityLocation(locations))put(facts,fact);
  else if(locations.some(l=>l.city==='Mannheim'&&l.country==='DE')&&locations.some(l=>l.city!=='Mannheim'))put(multi,fact);
  else excluded.push({sourceId:id,reason:'non_city_or_conflicting_postcode'});
 }
 const nextOffset=!ambiguous&&request.offset+rows.length<total?request.offset+request.pageSize:null,next=nextOffset===null?null:structuredEmployerRequest(adapter,nextOffset).url;
 return{facts:[...facts.values()],next,complete:!ambiguous&&nextOffset===null,nextOffset,multiLocationFacts:[...multi.values()],excluded,...(ambiguous?{diagnostic:ambiguous}:{})};
}
