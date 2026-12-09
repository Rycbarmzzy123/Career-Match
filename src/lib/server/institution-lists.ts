/** Normal public institutional lists and per-post JSON-LD. No transport, application or prose retention. */
import {parseDocument} from 'htmlparser2';
import type {OfficialFact} from './official-facts';
import type {OfficialListResult} from './official-list';

export type InstitutionAdapter='zi'|'rnv'|'roche';
export type InstitutionDetailRef={sourceId:string;title:string;url:string};
export type InstitutionResult=Omit<OfficialListResult,'facts'>&{
 facts:OfficialFact[];
 multiLocationFacts:OfficialFact[];
 detailRefs:InstitutionDetailRef[];
 observed:number;
 excluded:number;
 /** For ZI only: completion requires the listed detail refs to be independently validated. */
 listingComplete?:boolean;
};
type Node={type:string;name?:string;data?:string;attribs?:Record<string,string>;children?:Node[];parent?:Node|null};
const sites={zi:{origin:'https://www.einzigartigwir.de',path:'/stellenangebote/'},rnv:{origin:'https://www.rnv-online.de',path:'/karriere/stellenangebote/suche/'},roche:{origin:'https://careers.roche.com',path:'/global/en/search-results'}} as const;
const ziExcluded=new Set(['449','1382']);
const clean=(s:string,max=500)=>s.normalize('NFKC').replace(/\s+/g,' ').trim().slice(0,max);
const words=(n:Node):string=>n.type==='text'?n.data??'':['script','style','noscript'].includes(n.name??'')?'':(n.children??[]).map(words).join(' ');
const label=(n:Node,max=500)=>clean(words(n),max);
const scriptText=(n:Node)=>(n.children??[]).map(v=>v.data??'').join('');
const cls=(n:Node)=>n.attribs?.class?.split(/\s+/)??[];
function select(root:Node,predicate:(n:Node)=>boolean){const found:Node[]=[],stack=[root];let visited=0;while(stack.length){const n=stack.pop()!;if(++visited>200000)throw Error('Institution DOM bound');if(predicate(n))found.push(n);stack.push(...(n.children??[]).slice().reverse());}return found;}
const object=(value:unknown):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const values=(v:any)=>Array.isArray(v)?v:v===undefined||v===null?[]:[v];
const text=(v:unknown,max=240)=>typeof v==='string'?clean(v,max):'';
function category(title:string){return /arbeitnehmer[uü]berlassung|\bstaffing\b/i.test(title)?'staffing':/duale[snmr]?\s+stud|dual[ -]stud/i.test(title)?'dual_study':/ausbildung|auszubild|apprentice/i.test(title)?'apprenticeship':/werkstudent|studentische|working student/i.test(title)?'student':/praktik|\bintern(?:ship)?\b/i.test(title)?'internship':'employment';}
const nonvacancy=(title:string)=>/\binitiativbewerbung\b|\btalent\s*pool\b|\bunsolicited\b|\bfreiwilligendienst\b|\behrenamt\b|\b(?:FSJ|BFD)\b/i.test(title);
function checkedList(adapter:InstitutionAdapter,url:string){const u=new URL(url),s=sites[adapter];if(u.origin!==s.origin||u.pathname!==s.path||u.username||u.password||u.port||u.hash)throw Error('Unapproved institution list URL');
 if(adapter==='rnv'){if([...u.searchParams.keys()].some(k=>k!=='tx_solr[page]')||u.searchParams.getAll('tx_solr[page]').length>1||u.searchParams.has('tx_solr[page]')&&!/^(?:[1-9]|1\d|20)$/.test(u.searchParams.get('tx_solr[page]')!))throw Error('Unapproved rnv page');}
 else if(adapter==='zi'&&u.search)throw Error('ZI pagination has not been observed');
 else if(adapter==='roche'&&(u.searchParams.get('rk')!=='l-mannheim'||u.searchParams.get('sortBy')!=='Most relevant'||[...u.searchParams.keys()].some(k=>!['rk','sortBy'].includes(k))||[...u.searchParams.keys()].some(k=>u.searchParams.getAll(k).length!==1)))throw Error('Roche city-first-page scope required');
 return u;
}
export function institutionRequest(adapter:InstitutionAdapter,url?:string){const initial=adapter==='roche'?'https://careers.roche.com/global/en/search-results?rk=l-mannheim&sortBy=Most+relevant':sites[adapter].origin+sites[adapter].path;return{url:checkedList(adapter,url??initial).href,method:'GET' as const,minIntervalMs:adapter==='rnv'?120000:2100,maxListPages:adapter==='rnv'?2:1,maxDetailRequests:adapter==='zi'?40:0};}
function roleUrl(adapter:InstitutionAdapter,href:string,base:string){const u=new URL(href,base),valid=adapter==='zi'?u.origin===sites.zi.origin&&/^\/stellenangebote\/[^/]+-\d+\/$/.test(u.pathname):adapter==='rnv'?u.origin==='https://karriere.rnv-online.de'&&/^\/de\/jobs\/\d+\/[^/]+\/?$/.test(u.pathname):u.origin==='https://roche.wd3.myworkdayjobs.com'&&/^\/roche-ext\/job\/.+\/apply$/.test(u.pathname);
 if(!valid||u.username||u.password||u.port||u.search||u.hash)throw Error('Unapproved institution post link');return u;
}
export function ziDetailRequest(ref:InstitutionDetailRef){const u=roleUrl('zi',ref.url,sites.zi.origin);if(u.pathname.match(/-(\d+)\/$/)?.[1]!==ref.sourceId)throw Error('ZI detail identity mismatch');return{url:u.href,method:'GET' as const,minIntervalMs:2100};}
function empty():InstitutionResult{return{facts:[],multiLocationFacts:[],detailRefs:[],observed:0,excluded:0,next:null,complete:false};}
function put(out:Map<string,OfficialFact>,fact:OfficialFact){if(!fact.sourceId||!fact.title||/[\w.+-]+@[\w.-]+/.test(fact.title+' '+fact.location+' '+(fact.employer??'')))throw Error('Invalid institution fact');const prior=out.get(fact.sourceId);if(prior&&JSON.stringify(prior)!==JSON.stringify(fact))throw Error('Conflicting institution posting');out.set(fact.sourceId,fact);}

function parseZiList(document:Node,page:URL){const result=empty(),refs=new Map<string,InstitutionDetailRef>();const rows=select(document,n=>cls(n).includes('hs-stelle-row'));if(!rows.length)throw Error('ZI job-list rows not recognized');
 for(const row of rows){const anchors=select(row,n=>n.name==='a'&&cls(n).includes('hs-stelle'));if(!anchors.length)throw Error('ZI job row link missing');const links=anchors.map(n=>roleUrl('zi',n.attribs?.href??'',page.href));if(new Set(links.map(u=>u.href)).size!==1)throw Error('ZI row link conflict');const url=links[0],sourceId=url.pathname.match(/-(\d+)\/$/)![1],titleNode=select(row,n=>cls(n).includes('hs-stelle-title'))[0],title=titleNode?label(titleNode,240):'';if(!title)throw Error('ZI row title missing');result.observed++;if(ziExcluded.has(sourceId)||nonvacancy(title)){result.excluded++;continue;}const ref={sourceId,title,url:url.href},prior=refs.get(sourceId);if(prior&&JSON.stringify(prior)!==JSON.stringify(ref))throw Error('Conflicting ZI detail ref');refs.set(sourceId,ref);}
 const unresolvedPaging=select(document,n=>(n.name==='a'&&(n.attribs?.rel??'').split(/\s+/).includes('next'))||cls(n).some(c=>/pagination|pager|load[-_]?more/i.test(c))).length>0;
 result.detailRefs=[...refs.values()];result.listingComplete=!unresolvedPaging;return result;
}
function jsonLd(document:Node){const out:Record<string,any>[]=[];function visit(v:unknown,depth=0){if(depth>8)throw Error('JobPosting graph bound');if(Array.isArray(v)){if(v.length>200)throw Error('JobPosting array bound');for(const row of v)visit(row,depth+1);}else if(object(v)){if(values(v['@type']).some(t=>t==='JobPosting'||t==='https://schema.org/JobPosting'))out.push(v);if(v['@graph'])visit(v['@graph'],depth+1);}}
 for(const node of select(document,n=>n.name==='script'&&n.attribs?.type==='application/ld+json')){const raw=scriptText(node).trim();if(!raw||raw.length>1500000)continue;try{visit(JSON.parse(raw));}catch(error){if(error instanceof SyntaxError)throw Error('Unreadable JobPosting JSON-LD');throw error;}}return out;
}
const country=(v:unknown)=>{const s=text(object(v)?v.name??v['@id']:v,100);return /^(?:DE|DEU|Germany|Deutschland)$/i.test(s)?'DE':s;};
export function parseZiDetail(html:string,ref:InstitutionDetailRef):InstitutionResult{ziDetailRequest(ref);const result=empty();result.observed=1;if(ziExcluded.has(ref.sourceId)||nonvacancy(ref.title)){result.excluded=1;return result;}
 const posts=jsonLd(parseDocument(html) as unknown as Node);if(posts.length!==1)throw Error('ZI detail requires one physical JobPosting');const p=posts[0],id=text(object(p.identifier)?p.identifier.value:p.identifier,100);if(id&&id!==ref.sourceId)throw Error('ZI structured post identity conflict');const title=text(p.title);if(!title)throw Error('ZI structured title missing');if(nonvacancy(title)){result.excluded=1;return result;}
 if(p.jobLocationType==='TELECOMMUTE'||p.applicantLocationRequirements&& !p.jobLocation){result.excluded=1;return result;}
 const places=values(p.jobLocation).map(l=>object(l)&&object(l.address)?l.address:null).filter((v):v is Record<string,any>=>!!v);if(!places.length)throw Error('ZI physical job location missing');
 const names=[...new Set(places.map(l=>text(l.addressLocality,100)))];if(names.some(v=>!v))throw Error('ZI city missing');
 const expires=text(p.validThrough,80)||null;if(expires&&!Number.isFinite(Date.parse(expires)))throw Error('ZI posting expiry unreadable');
 const fact:OfficialFact={sourceId:ref.sourceId,title,sourceUrl:ref.url,location:names.join('; '),jobCategory:category(title),workMode:'unknown',employer:'Zentralinstitut für Seelische Gesundheit',contractType:values(p.employmentType).map(v=>text(v,80)).filter(Boolean).join('; ')||undefined,expiresAt:expires,street:[...new Set(places.map(l=>text(l.streetAddress,250)).filter(Boolean))].join('; ')||undefined};
 if(names.length>1){if(names.includes('Mannheim'))result.multiLocationFacts.push(fact);else result.excluded=1;return result;}
 if(names[0]!=='Mannheim'||places.some(l=>country(l.addressCountry)!=='DE'||!/^\d{5}$/.test(text(l.postalCode,10)))){result.excluded=1;return result;}
 const zips=[...new Set(places.map(l=>text(l.postalCode,10)))];fact.location=`Mannheim, Germany, ${zips.join(', ')}`;result.facts.push(fact);result.complete=true;return result;
}

function rnvLink(node:Node,base:string){if(node.name!=='a'||!node.attribs?.href)return null;try{const u=new URL(node.attribs.href,base);if(u.origin==='https://karriere.rnv-online.de'&&/^\/de\/jobs\/\d+\/[^/]+\/?$/.test(u.pathname))return roleUrl('rnv',u.href,base);return null;}catch{return null;}}
function parseRnv(document:Node,page:URL){const result=empty(),facts=new Map<string,OfficialFact>(),multi=new Map<string,OfficialFact>(),seen=new Set<string>(),signatures=new Map<string,string>();
 for(const anchor of select(document,n=>!!rnvLink(n,page.href))){const url=rnvLink(anchor,page.href)!,id=url.pathname.match(/^\/de\/jobs\/(\d+)\//)![1];let card:Node|null|undefined=anchor;
  for(let depth=0;card&&depth<5;depth++,card=card.parent){const ids=new Set(select(card,n=>!!rnvLink(n,page.href)).map(n=>rnvLink(n,page.href)!.pathname.match(/^\/de\/jobs\/(\d+)\//)![1]));if(ids.size!==1)break;
   const headings=select(card,n=>n.name==='h4');if(headings.length!==1)continue;const title=label(headings[0],240);
   const badges=select(card,n=>cls(n).some(c=>/badge|location|standort/i.test(c))).flatMap(n=>{const spans=(n.children??[]).filter(c=>c.name==='span');if(spans.length<2)return[];const value=label(spans[1]);return /Mannheim|Ludwigshafen|Heidelberg|K[aä]fertal|Verkehrsgebiet|Edingen/i.test(value)?[value]:[];});
   const locations=[...new Set(badges)];if(locations.length!==1)continue;const location=locations[0],signature=JSON.stringify([title,location,url.href]);if(seen.has(id)){if(signatures.get(id)!==signature)throw Error('Conflicting rnv post identity');break;}seen.add(id);signatures.set(id,signature);result.observed++;
   if(nonvacancy(title)){result.excluded++;break;}const fact:OfficialFact={sourceId:id,title,sourceUrl:url.href,location,jobCategory:category(title),workMode:'unknown',employer:'Rhein-Neckar-Verkehr GmbH'};
   if(location==='Mannheim')put(facts,{...fact,location:'Mannheim, Germany'});else if(/(?:^|[,/])\s*Mannheim\s*(?:[,/]|$)/.test(location))put(multi,fact);else result.excluded++;break;
  }
  if(!seen.has(id))throw Error('rnv title/location badge not recognized');
 }
 if(!result.observed)throw Error('rnv job cards not recognized');
 const current=Number(page.searchParams.get('tx_solr[page]')??1),nextPages=new Map<number,string>();
 for(const node of select(document,n=>n.name==='a'&&!!n.attribs?.href)){let u:URL;try{u=new URL(node.attribs!.href,page);}catch{continue;}if(u.origin!==page.origin||u.pathname!==page.pathname||!u.searchParams.has('tx_solr[page]'))continue;const valid=checkedList('rnv',u.href),n=Number(valid.searchParams.get('tx_solr[page]'));if(n>current)nextPages.set(n,valid.href);}
 result.next=[...nextPages].sort((a,b)=>a[0]-b[0])[0]?.[1]??null;
 const pager=select(document,n=>cls(n).some(c=>/pagination|pager/i.test(c))).length>0,unresolved=select(document,n=>cls(n).some(c=>/load[-_]?more/i.test(c))).length>0;
 result.facts=[...facts.values()];result.multiLocationFacts=[...multi.values()];result.complete=!result.next&&!unresolved&&(pager||current>1);return result;
}

/** Extract one JSON value without executing the surrounding Phenom script. */
function embeddedJson(document:Node,key:string){for(const node of select(document,n=>n.name==='script')){const raw=scriptText(node),mark=raw.indexOf('"'+key+'"');if(mark<0)continue;const colon=raw.indexOf(':',mark+key.length+2);if(colon<0)continue;let at=colon+1;while(/\s/.test(raw[at]??'')&&at<raw.length)at++;if(raw[at]!=='{')continue;let depth=0,quoted=false,escaped=false;for(let i=at;i<raw.length;i++){const c=raw[i];if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;}else if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&!--depth)return JSON.parse(raw.slice(at,i+1));}}throw Error('Roche embedded search JSON not recognized');}
function rocheLocations(row:Record<string,any>){const physical=values(row.multi_location_array).map(v=>object(v)?text(v.location,500):'').filter(Boolean);if(!physical.length)throw Error('Roche physical location array missing');return[...new Set(physical)];}
function parseRoche(document:Node,page:URL){const result=empty(),payload=embeddedJson(document,'eagerLoadRefineSearch');if(!object(payload)||payload.status!==200||!object(payload.data)||!Array.isArray(payload.data.jobs)||payload.data.jobs.length>100||!Number.isSafeInteger(payload.totalHits)||!Number.isSafeInteger(payload.hits)||payload.hits!==payload.data.jobs.length||payload.totalHits<payload.hits)throw Error('Roche scoped response shape mismatch');
 const facts=new Map<string,OfficialFact>(),multi=new Map<string,OfficialFact>();
 for(const row of payload.data.jobs){if(!object(row))throw Error('Roche job row unreadable');const locations=rocheLocations(row),cities=[...new Set(locations.map(s=>s.split(',')[0].trim()))];if(!locations.some(s=>/^Mannheim,\s*Baden-Wurttemberg,\s*Germany$/.test(s)))throw Error('Roche city search changed scope');
  const id=text(row.jobId,100),title=text(row.title),url=roleUrl('roche',text(row.applyUrl,1800),page.href);if(!/^\d{6}-\d+$/.test(id)||!title)throw Error('Roche job identity missing');result.observed++;if(nonvacancy(title)){result.excluded++;continue;}
  const fact:OfficialFact={sourceId:id,title,sourceUrl:url.href,location:locations.join('; '),jobCategory:category(title),workMode:'unknown',employer:'Roche',contractType:text(row.type,100)||undefined};
  if(cities.length===1&&cities[0]==='Mannheim'&&locations.every(s=>/^Mannheim,\s*Baden-Wurttemberg,\s*Germany$/.test(s)))put(facts,{...fact,location:'Mannheim, Germany'});else put(multi,fact);
 }
 result.facts=[...facts.values()];result.multiLocationFacts=[...multi.values()];result.complete=payload.hits===payload.totalHits;return result;
}
export function parseInstitutionList(adapter:InstitutionAdapter,html:string,url:string):InstitutionResult{const page=checkedList(adapter,url);if(Buffer.byteLength(html)>2097152)throw Error('Institution response byte bound');const document=parseDocument(html) as unknown as Node;return adapter==='zi'?parseZiList(document,page):adapter==='rnv'?parseRnv(document,page):parseRoche(document,page);}
