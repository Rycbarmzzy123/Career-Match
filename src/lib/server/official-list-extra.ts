/** Source-specific public-list facts only. No transport, applicant data, contacts or descriptions are returned. */
import {parseDocument} from 'htmlparser2';
import type {OfficialListFact,OfficialListResult} from './official-list';

export type ExtraOfficialAdapter='bilfinger'|'awo'|'bbt';
type Node={type:string;name?:string;data?:string;attribs?:Record<string,string>;children?:Node[];parent?:Node|null};
const endpoints={bilfinger:['https://jobs.bilfinger.com','/search/'],awo:['https://www.awo-jobs.de','/awo-kreisverband-mannheim-ev'],bbt:['https://www.bk-julia-lanz.de','/bkjl/bildung-karriere/stellenboerse/']} as const;
const clean=(value:string)=>value.normalize('NFKC').replace(/\s+/g,' ').trim();
const text=(node:Node):string=>node.type==='text'?node.data??'':['script','style','noscript'].includes(node.name??'')?'':(node.children??[]).map(text).join(' ');
const words=(node:Node)=>clean(text(node));
const classes=(node:Node)=>node.attribs?.class?.split(/\s+/)??[];
const has=(node:Node,name:string)=>classes(node).includes(name);
function select(root:Node,predicate:(node:Node)=>boolean){
 const found:Node[]=[],stack=[root];let visited=0;
 while(stack.length){const node=stack.pop()!;if(++visited>200000)throw Error('Official list DOM bound exceeded');if(predicate(node))found.push(node);stack.push(...(node.children??[]).slice().reverse());}
 return found;
}
const first=(root:Node,predicate:(node:Node)=>boolean)=>select(root,predicate)[0];
function ancestor(node:Node,predicate:(node:Node)=>boolean){for(let value:Node|null|undefined=node,depth=0;value&&depth<12;value=value.parent,depth++)if(predicate(value))return value;return undefined;}
function pageUrl(adapter:ExtraOfficialAdapter,url:string){
 const page=new URL(url),[origin,path]=endpoints[adapter];
 if(page.origin!==origin||page.username||page.password||page.port||page.pathname!==path)throw Error('Unapproved official list URL');
 const allowed=adapter==='bilfinger'?['q','locationsearch','startrow','sortColumn','sortDirection']:adapter==='bbt'?['moreId29534281']:[];
 if([...page.searchParams].some(([key,value])=>!allowed.includes(key)||page.searchParams.getAll(key).length!==1||key==='moreId29534281'&&!/^\d{1,3}$/.test(value)))throw Error('Unapproved official list query');
 if(adapter==='bilfinger'&&page.searchParams.get('locationsearch')!=='Mannheim')throw Error('Bilfinger city search is required');
 page.hash='';return page;
}
function roleUrl(adapter:ExtraOfficialAdapter,href:string,page:URL){
 const url=new URL(href,page),origin=adapter==='bbt'?'https://jobs.zent.bbtgruppe.de':page.origin;
 if(url.origin!==origin||url.username||url.password||url.port)throw Error('Official role host mismatch');
 const pattern=adapter==='bilfinger'?/^\/job\/[^/]+\/\d+\/?$/:adapter==='awo'?/^\/stellenangebote\/stellenangebot\/\d+-[^/]+\/?$/:/^\/jobposting\/[a-f0-9]{32,64}\/?$/i;
 if(!pattern.test(url.pathname))throw Error('Unexpected official role path');
 for(const key of [...url.searchParams.keys()])if(/^utm_/i.test(key)||adapter==='bbt'&&key==='ref')url.searchParams.delete(key);
 url.hash='';return url;
}
function category(title:string){
 if(/duale[snmr]?\s+stud(?:ium|ien)|dual[ -]stud/i.test(title))return'dual_study';
 if(/ausbildung|auszubild|abiturientenprogramm/i.test(title))return'apprenticeship';
 if(/praktik/i.test(title))return'internship';
 if(/werkstudent|studentenjob|studentische/i.test(title))return'student';
 return'employment';
}
const excluded=(title:string)=>/initiativbewerbung|talent\s*pool|ehrenamt|bundesfreiwilligen|freiwilliges?\s+soziales?\s+jahr|\b(?:FSJ|BFD)\b/i.test(title);
function put(rows:Map<string,OfficialListFact>,fact:OfficialListFact){
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(fact.sourceId)||!fact.title||fact.title.length>240||fact.location.length>500||/[\w.+-]+@[\w.-]+/.test(fact.title+' '+fact.location))throw Error('Invalid official list fact');
 if(excluded(fact.title))return;
 const prior=rows.get(fact.sourceId);if(prior&&JSON.stringify(prior)!==JSON.stringify(fact))throw Error('Conflicting official post identity');rows.set(fact.sourceId,fact);
}
function disabled(node:Node){return!!ancestor(node,n=>n.attribs?.['aria-disabled']==='true'||n.attribs?.disabled!==undefined||has(n,'disabled'));}
/** Missing counts or JavaScript-only controls remain partial; they never prove a terminal empty list. */
function pagination(document:Node,page:URL,observed:number,adapter:ExtraOfficialAdapter){
 const regions=select(document,n=>classes(n).some(c=>/pagination|pager|listPagination/.test(c)));
 const inRegion=(node:Node)=>!!ancestor(node,n=>regions.includes(n));
 const candidates=select(document,n=>n.name==='a'&&!disabled(n)&&((n.attribs?.rel??'').split(/\s+/).includes('next')||inRegion(n)&&(/(?:^|[-_])next(?:$|[-_])/.test(n.attribs?.class??'')||/^(?:next|weiter|nächste(?:\s+seite)?|[›»>])$/i.test(words(n)||n.attribs?.['aria-label']||''))||adapter==='bbt'&&/(?:^|\b)(?:listMore|listLoader|loadMore)(?:\b|$)/i.test(n.attribs?.class??'')&&/moreId29534281=/.test(n.attribs?.href??'')));
 const nexts=new Set<string>();let unresolved=false;
 for(const node of candidates){const href=node.attribs?.href?.trim();if(!href||href==='#'||/^javascript:/i.test(href)){unresolved=true;continue;}const next=pageUrl(adapter,new URL(href,page).href);if(next.href===page.href)throw Error('Repeated official next page');nexts.add(next.href);}
 if(nexts.size>1)throw Error('Ambiguous official next page');
 const labels=regions.map(words),range=labels.map(label=>label.match(/(?:Ergebnisse\s*)?(\d+)\s*[–-]\s*(\d+)\s+(?:von|of)\s+(\d+)/i)).find(Boolean);
 const pageLabel=labels.map(label=>label.match(/(?:Seite|Page)\s+(\d+)\s+(?:von|of)\s+(\d+)/i)).find(Boolean);
 let terminal=false;
 if(range){const start=Number(range[1]),end=Number(range[2]),total=Number(range[3]);if(end<start||end>total||observed!==(total===0?0:end-start+1))throw Error('Official pagination count mismatch');terminal=end===total;}
 else if(pageLabel)terminal=observed>0&&Number(pageLabel[1])===Number(pageLabel[2])&&Number(pageLabel[1])>0;
 if(terminal&&(nexts.size||unresolved))throw Error('Contradictory official terminal page');
 return{next:[...nexts][0]??null,complete:terminal&&!nexts.size&&!unresolved};
}
function bilfinger(document:Node,page:URL):OfficialListResult{
 const anchors=select(document,n=>n.name==='a'&&has(n,'jobTitle-link')),rows=new Map<string,OfficialListFact>(),observed=new Set<string>();
 if(!anchors.length&&!first(document,n=>has(n,'job-tile')||has(n,'job-tile-results')||n.attribs?.id==='searchresults'))throw Error('Bilfinger result layout not recognized');
 for(const anchor of anchors){
  const url=roleUrl('bilfinger',anchor.attribs?.href??'',page),sourceId=url.pathname.match(/\/(\d+)\/?$/)![1];observed.add(sourceId);
  // The official canonical result URL itself carries Mannheim, BW and its postal code.
  const postal=url.pathname.match(/^\/job\/Mannheim-[^/]+-BW-(68\d{3})\/\d+\/?$/i)?.[1];if(!postal)continue;
  const row=ancestor(anchor,n=>has(n,'job-tile')||has(n,'job-id-'+sourceId));
  if(row){const cityFields=select(row,n=>has(n,'city')||has(n,'location'));if(cityFields.some(n=>!/(?:^|\s)Mannheim(?:$|,|\s)/i.test(words(n))))continue;}
  const title=words(anchor);put(rows,{sourceId,title,sourceUrl:url.href,location:`Mannheim, BW, DE, ${postal}`,jobCategory:category(title),workMode:'unknown'});
 }
 return{facts:[...rows.values()],...pagination(document,page,observed.size,'bilfinger')};
}
function awo(document:Node,page:URL):OfficialListResult{
 const items=select(document,n=>n.name==='div'&&has(n,'jobitem')),rows=new Map<string,OfficialListFact>(),observed=new Set<string>();
 if(!items.length&&!first(document,n=>has(n,'joblist')||has(n,'job-list')||has(n,'jobs-list')))throw Error('AWO result layout not recognized');
 for(const item of items){
  const heading=first(item,n=>n.name==='h3'&&has(n,'offertitle')),anchor=heading&&first(heading,n=>n.name==='a');if(!anchor)throw Error('AWO result title missing');
  const url=roleUrl('awo',anchor.attribs?.href??'',page),sourceId=url.pathname.match(/\/stellenangebot\/(\d+)-/)![1];observed.add(sourceId);
  const field=first(item,n=>n.name==='li'&&has(n,'einsatzort'));if(!field)throw Error('AWO result city missing');
  const location=words(field).replace(/^(?:Einsatzort|Arbeitsort|Ort)\s*:?\s*/i,'');if(!/^68\d{3}\s+Mannheim(?:-[\p{L}]+)*$/u.test(location))continue;
  const title=words(anchor);put(rows,{sourceId,title,sourceUrl:url.href,location,jobCategory:category(title),workMode:'unknown'});
 }
 // These two observed IDs may be a repost, not two independently supported vacancies.
 // Keep the newer official ID as the representative only when both facts still agree.
 const recent=rows.get('186596'),older=rows.get('168363');
 if(recent&&older&&recent.title===older.title&&recent.location===older.location){rows.delete('168363');rows.set('186596',{...recent,jobCategory:'potential_repost'});}
 return{facts:[...rows.values()],...pagination(document,page,observed.size,'awo')};
}
function bbt(document:Node,page:URL):OfficialListResult{
 const items=select(document,n=>n.name==='li'&&has(n,'listEntryObject-jobOffer_var')),rows=new Map<string,OfficialListFact>(),observed=new Set<string>();
 if(!items.length&&!first(document,n=>has(n,'listDefault')||has(n,'listEntries')))throw Error('BBT result layout not recognized');
 for(const item of items){
  const heading=first(item,n=>has(n,'listEntryTitle')),anchor=heading&&first(heading,n=>n.name==='a');if(!anchor)throw Error('BBT result title missing');
  const url=roleUrl('bbt',anchor.attribs?.href??'',page),sourceId=url.pathname.match(/\/jobposting\/([a-f0-9]{32,64})\/?$/i)![1];observed.add(sourceId);
  const field=first(item,n=>has(n,'listEntryDateLine'));if(!field)throw Error('BBT result city missing');
  if(!/^(?:Brüderklinikum|Bruederklinikum)\s+Julia\s+Lanz,\s*Mannheim$/i.test(words(field)))continue;
  // This observed legal opening explicitly offers alternative cities in its list teaser.
  // Teaser text is inspected only to exclude ambiguity and is never returned or stored.
  const description=first(item,n=>has(n,'listEntryDescription')),teaser=description?words(description):'';
  if(sourceId==='a37d85e34854f2d1131010d21be0697b6ed298f70'||/wahlweise|alternative[nrsm]?\s+standort|mehrere[nrsm]?\s+standorte|Mannheim\s+(?:oder|und|\/)\s*[A-ZÄÖÜ]/.test(teaser))continue;
  const title=words(anchor);put(rows,{sourceId,title,sourceUrl:url.href,location:'Mannheim',jobCategory:category(title),workMode:'unknown'});
 }
 return{facts:[...rows.values()],...pagination(document,page,observed.size,'bbt')};
}
export function parseExtraOfficialList(adapter:ExtraOfficialAdapter,html:string,url:string):OfficialListResult{
 if(Buffer.byteLength(html)>2097152)throw Error('Official HTML exceeds two-MiB parser bound');
 const page=pageUrl(adapter,url),document=parseDocument(html) as unknown as Node,title=first(document,n=>n.name==='title');
 if(title&&/access denied|just a moment|captcha/i.test(words(title)))throw Error('Official list challenge');
 return adapter==='bilfinger'?bilfinger(document,page):adapter==='awo'?awo(document,page):bbt(document,page);
}
