import {createHash} from 'node:crypto';
import type {FeedBinding} from './licensed-policy';
import type {LicensedJob} from './licensed-posts';
import {safeFeedUrl} from './licensed-posts';
import {aldiLocationEvidence} from '../mannheim-postal';
export type OfficialFact={sourceId:string;title:string;sourceUrl:string;location:string;jobCategory:string;workMode:'unknown'|'hybrid';explicitWorkMode?:'onsite';expiresAt?:string|null;employer?:string;street?:string;postingId?:string;contractType?:string;entryLevel?:string;employmentArea?:string;department?:string;postalCode?:string;rawState?:string;cityEvidenceUrl?:string;country?:string};
const EUROPE_CODES=new Set(['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE','GB']);
const hash=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,32);
const clean=(s:string,max=240)=>s.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,max);
/** City comes from each row, never the search heading or employer's name. */
export function projectOfficial(feed:FeedBinding,fact:OfficialFact,checked:string):LicensedJob|null{
 if(feed.provider!=='official_html'||!feed.adapter||!Number.isFinite(Date.parse(checked)))return null;
 const url=safeFeedUrl(fact.sourceUrl),title=clean(fact.title),location=clean(fact.location,500),id=clean(fact.sourceId,160);
 // Europe-wide lists carry each row's own "City, Country" and ISO code (checked by the parser); all others stay Mannheim-only.
 const europe=feed.adapter==='successfactors-europe';
 const europeCity=europe&&!!fact.country&&EUROPE_CODES.has(fact.country)&&/^[^,]{1,80}, [A-Za-z ]{4,30}$/.test(location)?location.split(',')[0]:null;
 const city=europe?!!europeCity:location==='Mannheim'||/^Mannheim,\s*(?:DE|Deutschland|Germany)$/i.test(location)||/^Mannheim,.*\b68\d{3}\b/.test(location)||/^68\d{3}\s+Mannheim(?:[-/][\p{L}-]+)?$/u.test(location);
 if(!url||new URL(url).origin!==(feed.job_origin??feed.origin)||!id||!title||!city||/initiativbewerbung|ehrenamt|freiwilligendienst|\b(?:FSJ|BFD)\b/i.test(title)||/[\w.+-]+@[\w.-]+/.test(title+' '+location))return null;
 const newPatterns:Record<string,RegExp>={suedzucker:/^\/[a-z]{2}\/jobs\/\d+\/[^/]+\/?$/,phoenix:/^\/[a-z]{2}\/p\/hp-germany\/jobs\/\d+\/[^/]+\/?$/,osapiens:/^\/(?:[a-z]{2}\/)?postings\/[a-f0-9-]{36}\/?$/i,'daimler-truck':/^\/index\.php$/,'th-mannheim-bite':/^\/jobposting\/[a-f0-9]{32,64}$/,'dhbw-mannheim-bite':/^\/jobposting\/[a-f0-9]{32,64}$/,zi:/^\/stellenangebote\/[^/]+-\d+\/$/,rnv:/^\/de\/jobs\/\d+\/[^/]+\/?$/,roche:/^\/roche-ext\/job\/.+\/apply$/};
 const expected=newPatterns[feed.adapter]??(feed.adapter==='aldi'?/\/Karriere\/job\/.+\/\d+\/$/:feed.adapter==='rewe'?/^\/jobs\/(?!suche).+\.html$/:feed.adapter==='mvv'?/^\/karriere\/jobportal\/job\/.+/:['bilfinger','successfactors','successfactors-europe'].includes(feed.adapter)?/^\/(?:[A-Za-z0-9_-]+\/)*job\/.+\/\d+\/$/:feed.adapter==='awo'?/^\/stellenangebote\/stellenangebot\/\d+-.+/:feed.adapter==='bbt'?/^\/jobposting\/[a-f0-9]{32,64}$/:feed.adapter==='dm'?/^\/job\/.+\/\d+\/$/:feed.adapter==='lidl'?/^\/jobs\/.+-\d+$/:/^\/stellenanzeige\/.+-172512\.html$/);
 if(!expected.test(new URL(url).pathname))return null;
 if(feed.adapter==='daimler-truck'&&(new URL(url).searchParams.get('ac')!=='jobad'||new URL(url).searchParams.get('id')!==id||[...new URL(url).searchParams.keys()].some(k=>!['ac','id'].includes(k))))return null;
 const expires=fact.expiresAt??null;if(expires&&(!Number.isFinite(Date.parse(expires))||Date.parse(expires)<=Date.parse(checked)))return null;
 const employer=clean(fact.employer??feed.label??feed.id,160);if(/[\w.+-]+@[\w.-]+/.test(employer+' '+(fact.street??'')))return null;
 return{...(fact.postalCode?{postal_code:fact.postalCode}:{}),...(fact.rawState?{raw_admin1:fact.rawState}:{}),...(fact.cityEvidenceUrl?{city_evidence_url:fact.cityEvidenceUrl}:{}),...(feed.adapter==='aldi'?aldiLocationEvidence(location):{}),job_id:'official:'+hash(feed.id+'|'+id),source_id:feed.id,employer_id:'employer:'+hash(employer.toLowerCase()),source:'official_html',source_url:url,board_token:feed.id,post_id:id,company:employer,title,location,fetched_at:checked,validated_at:checked,updated_at:null,departments:fact.department?[clean(fact.department)]:[],job_category:fact.jobCategory,contract_type:fact.contractType?clean(fact.contractType):null,street:fact.street?clean(fact.street,300):null,posting_id:fact.postingId??null,entry_level:fact.entryLevel?clean(fact.entryLevel):null,employment_area:fact.employmentArea?clean(fact.employmentArea):null,jd:'',availability:'current',countries:[europe?fact.country!:'DE'],country_status:'in_scope',mapped_city_id:null,city_label:europeCity??'Mannheim',location_kind:'city',feature_status:'metadata_only',work_mode:fact.explicitWorkMode==='onsite'?'onsite':fact.workMode==='hybrid'?'hybrid':'unknown',expires_at:expires,source_credit_url:feed.adapter==='dm'?'https://www.dm-jobs.de/job-listing/':feed.adapter==='lidl'?'https://jobs.lidl.de/suche':new URL(feed.path,feed.origin).href,source_credit_name:feed.label??'Official careers page',provenance:[]};
}
