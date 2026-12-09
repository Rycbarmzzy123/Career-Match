/** Separate, source-specific minimal-facts assessments; never inherit an API grant. */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import type {FeedBinding} from './licensed-policy';
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const endpoints={aldi:['https://jobs.aldi-sued.de','/go/Jobs-in-Mannheim/8790801/'],rewe:['https://karriere.rewe.de','/jobs/suche'],mvv:['https://www.mvv.de','/karriere/jobportal'],bilfinger:['https://jobs.bilfinger.com','/search/'],awo:['https://www.awo-jobs.de','/awo-kreisverband-mannheim-ev'],bbt:['https://www.bk-julia-lanz.de','/bkjl/bildung-karriere/stellenboerse/']} as const;
const ids={aldi:'official:aldi-sued:mannheim',rewe:'official:rewe:mannheim',mvv:'official:mvv:mannheim',bilfinger:'official:bilfinger:mannheim',awo:'official:awo:mannheim',bbt:'official:bbt:mannheim'} as const;
const additional:Record<string,{adapter:string;origin:string;path:string;query?:Record<string,string>;job_origin?:string;max_pages?:number;delay?:number}>= {
 'official:dm:mannheim':{adapter:'dm',origin:'https://www.dm-jobs.de',path:'/api/job/search'},
 'official:lidl:mannheim':{adapter:'lidl',origin:'https://jobs.lidl.de',path:'/api/v1/search'},
 'official:rossmann:mannheim':{adapter:'rossmann',origin:'https://jobs.rossmann.de',path:'/stellenanzeige/ausbildung-zum-verkaeufer-m-w-d-einzelhandelskaufmann-m-w-d-2027-am-standort-mannheim-25-172512.html'},
 'official:fuchs:mannheim':{adapter:'successfactors',origin:'https://jobs.fuchs.com',path:'/search/',query:{q:'Mannheim'}},
 'official:alstom:mannheim':{adapter:'successfactors',origin:'https://jobsearch.alstom.com',path:'/search/',query:{q:'',locationsearch:'Mannheim'}},
 'official:deere:mannheim':{adapter:'successfactors',origin:'https://jobs.deere.com',path:'/search/',query:{q:'Mannheim'}},
 // Owner addition 13 Nov 2026: whole Volkswagen Group careers list; only rows whose own location is a UK/EU city are kept.
 'official:volkswagen-group:europe':{adapter:'successfactors-europe',origin:'https://jobs.volkswagen-group.com',path:'/search/',query:{q:'',sortColumn:'referencedate',sortDirection:'desc'}},
 'official:suedzucker:mannheim':{adapter:'suedzucker',origin:'https://suedzucker-gruppe.dvinci-easy.com',path:'/jobPublication/list.json',query:{fields:'small'}},
 'official:phoenix:mannheim':{adapter:'phoenix',origin:'https://jobs.phoenixgroup.eu',path:'/portal/hp-germany/jobPublication/list.json'},
 'official:osapiens:mannheim':{adapter:'osapiens',origin:'https://careers.osapiens.com',path:'/postings.json'},
 'official:daimler-truck:mannheim':{adapter:'daimler-truck',origin:'https://global-jobboard-api-jobsearch.daimlertruck.com',path:'/search/',job_origin:'https://jobsearch.daimlertruck.com'},
 'official:th-mannheim-bite:mannheim':{adapter:'th-mannheim-bite',origin:'https://jobs.b-ite.com',path:'/api/v1/postings/search',job_origin:'https://karriere.hs-mannheim.de'},
 'official:dhbw-mannheim-bite:mannheim':{adapter:'dhbw-mannheim-bite',origin:'https://jobs.b-ite.com',path:'/api/v1/postings/search',job_origin:'https://www.jobs-dhbw.de'},
 'official:zi:mannheim':{adapter:'zi',origin:'https://www.einzigartigwir.de',path:'/stellenangebote/',max_pages:41},
 'official:rnv:mannheim':{adapter:'rnv',origin:'https://www.rnv-online.de',path:'/karriere/stellenangebote/suche/',job_origin:'https://karriere.rnv-online.de',delay:120},
 'official:roche:mannheim':{adapter:'roche',origin:'https://careers.roche.com',path:'/global/en/search-results',query:{rk:'l-mannheim',sortBy:'Most relevant'},job_origin:'https://roche.wd3.myworkdayjobs.com'}
};
export const officialAssessmentPath=()=>resolve(process.env.CAREERMATCH_OFFICIAL_FEED_CONFIG??'config/official-feed-assessments.json');
export function officialFeedBindings():{feeds:FeedBinding[];key:string}{
 try{
  const selected=officialAssessmentPath();if(!selected.startsWith(resolve('config')+'/')&&!selected.startsWith(resolve('config')+'\\'))throw Error('Source assessment must stay in config');
  const file=JSON.parse(readFileSync(selected,'utf8'));
  if(file.version!==1||!Array.isArray(file.records)||file.records.length>32)throw Error('Unsupported official source assessment');
  const feeds:FeedBinding[]=file.records.filter((r:any)=>{
   const target=endpoints[r.adapter as keyof typeof endpoints],extra=additional[r.id];
   const exact=extra?r.adapter===extra.adapter&&r.origin===extra.origin&&r.path===extra.path&&hash(r.query??{})===hash(extra.query??{}):r.id===ids[r.adapter as keyof typeof ids]&&target&&r.origin===target[0]&&r.path===target[1];
   return r.enabled===true&&exact&&r.decision==='allow_minimal_facts'&&r.country==='DE'&&r.robots_list_path==='allowed'&&r.no_raw_body===true&&r.no_contacts===true&&r.no_full_description===true&&r.refresh_seconds===86400&&r.max_without_success_seconds===172800&&Number.isInteger(r.max_response_bytes)&&r.max_response_bytes>0&&r.max_response_bytes<=2097152&&Number.isInteger(r.max_pages)&&r.max_pages>=1&&r.max_pages<=(extra?.max_pages??8)&&typeof r.label==='string'&&r.label.length>0&&r.label.length<=160&&(extra?.job_origin?r.job_origin===extra.job_origin:(!r.job_origin||r.adapter==='bbt'&&r.job_origin==='https://jobs.zent.bbtgruppe.de'))&&(r.robots_delay_seconds??2.1)===(extra?.delay??2.1)&&typeof r.evidence==='string'&&r.evidence.length>0;
  }).map((r:any)=>({id:r.id,provider:'official_html',adapter:r.adapter,label:r.label,country:r.country,origin:r.origin,path:r.path,policy_record_sha256:hash(r),refresh_seconds:r.refresh_seconds,max_without_success_seconds:r.max_without_success_seconds,max_response_bytes:r.max_response_bytes,max_pages:r.max_pages,job_origin:r.job_origin,query:r.query,robots_delay_seconds:r.robots_delay_seconds??2.1,enabled:true}));
  return{feeds,key:hash(file)};
 }catch{return{feeds:[],key:'no-official-fact-sources'};}
}
