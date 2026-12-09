/** Shared SuccessFactors HTML facts parser. The caller supplies the reviewed exact list origin/path. */
import {parseDocument} from 'htmlparser2';
import type {OfficialListFact,OfficialListResult} from './official-list';

type Node={type:string;name?:string;data?:string;attribs?:Record<string,string>;children?:Node[];parent?:Node|null};
/** 'mannheim' keeps only Mannheim rows (pilot sources); 'europe' keeps rows whose own location field names a UK/EU city. */
type Spec={origin:string;path:string;scope?:'mannheim'|'europe'};
const EUROPE:Record<string,string>={AT:'Austria',BE:'Belgium',BG:'Bulgaria',HR:'Croatia',CY:'Cyprus',CZ:'Czechia',DK:'Denmark',EE:'Estonia',FI:'Finland',FR:'France',DE:'Germany',GR:'Greece',HU:'Hungary',IE:'Ireland',IT:'Italy',LV:'Latvia',LT:'Lithuania',LU:'Luxembourg',MT:'Malta',NL:'Netherlands',PL:'Poland',PT:'Portugal',RO:'Romania',SK:'Slovakia',SI:'Slovenia',ES:'Spain',SE:'Sweden',GB:'United Kingdom'};
/** "Osnabrück, DE, 49084" → {city:"Osnabrück", country:"DE"}; anything else (no city, other country, extra parts) → null. */
export function europeanLocation(raw:string){
 const tokens=clean(raw).replace(/^(?:location|standort|ort)\s*:\s*/i,'').split(',').map(clean).filter(Boolean);
 if(tokens.length<2||tokens.length>3)return null;
 const [city,code,postal]=tokens;
 if(!EUROPE[code]||!/^\p{L}[\p{L}\p{M} .'’()-]{0,80}$/u.test(city)||/^[A-Z]{2}$/.test(city)||postal!==undefined&&!/^[A-Z0-9][A-Z0-9 -]{1,9}$/i.test(postal))return null;
 return{city,country:code,location:`${city}, ${EUROPE[code]}`};
}
const clean=(value:string)=>value.normalize('NFKC').replace(/\s+/g,' ').trim();
const text=(node:Node):string=>node.type==='text'?node.data??'':['script','style','noscript'].includes(node.name??'')?'':(node.children??[]).map(text).join(' ');
const words=(node:Node)=>clean(text(node));
const classes=(node:Node)=>node.attribs?.class?.split(/\s+/)??[];
const hasClass=(node:Node,value:string)=>classes(node).includes(value);
function select(root:Node,predicate:(node:Node)=>boolean){
 const result:Node[]=[],pending=[root];let visited=0;
 while(pending.length){const node=pending.pop()!;if(++visited>200000)throw Error('SuccessFactors DOM bound exceeded');if(predicate(node))result.push(node);pending.push(...(node.children??[]).slice().reverse());}return result;
}
function pageUrl(url:string,spec:Spec){
 const page=new URL(url),origin=new URL(spec.origin);
 if(origin.origin!==spec.origin||origin.protocol!=='https:'||origin.username||origin.password||origin.port||!spec.path.startsWith('/')||spec.path.includes('?')||spec.path.includes('#')||/\/services(?:\/|$)/i.test(spec.path)||page.origin!==spec.origin||page.username||page.password||page.port||page.pathname!==spec.path)throw Error('Unapproved SuccessFactors list URL');
 page.hash='';return page;
}
function roleUrl(href:string,page:URL){
 try{const url=new URL(href,page);if(url.origin!==page.origin||url.username||url.password||url.port||/\/services(?:\/|$)/i.test(url.pathname)||!/^\/(?:[A-Za-z0-9_-]+\/)*job\/[^/]+\/\d+\/?$/.test(url.pathname))return null;
  url.hash='';for(const key of [...url.searchParams.keys()])if(/^utm_/i.test(key))url.searchParams.delete(key);return url;
 }catch{return null;}
}
function locationNodes(node:Node){
 const candidates=select(node,n=>classes(n).some(c=>/^(?:colLocation|jobLocation|job-location|location)$/i.test(c))||n.attribs?.['data-location']!==undefined);
 return candidates.filter(n=>!candidates.some(child=>child!==n&&select(n,x=>x===child).length>0));
}
/** Only the actual location field is evidence: neither q=Mannheim nor a title/URL can supply a city. */
function mannheim(raw:string){
 const value=clean(raw).replace(/^(?:location|standort|ort)\s*:\s*/i,''),tokens=value.split(',').map(clean).filter(Boolean);
 if(tokens[0]!=='Mannheim')return null;
 const rest=tokens.slice(1),country=rest.some(t=>/^(?:DE|Deutschland|Germany)$/i.test(t));if(!country)return null;
 const folded=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').replace(/[\s_-]/g,'').toLowerCase();
 if(rest.some(t=>!(/^(?:DE|Deutschland|Germany)$/i.test(t)||/^68\d{3}$/.test(t)||['bw','badenwurttemberg'].includes(folded(t)))))return null;
 const postal=rest.find(t=>/^68\d{3}$/.test(t));return postal?`${postal} Mannheim`:'Mannheim';
}
function jobCategory(title:string,extra:string){
 const value=title+' '+extra;
 if(/arbeitnehmerüberlassung|zeitarbeit|leiharbeit|temporary\s+agency|staffing/i.test(value))return'staffing';
 if(/duale[snmr]?\s+(?:studium|student)|dual[ -]stud/i.test(value))return'dual_study';
 if(/ausbildung|auszubild|apprentice|abiturientenprogramm/i.test(value))return'apprenticeship';
 if(/praktik|internship|(?:^|\W)VIE(?:\W|$)/i.test(value))return'internship';
 if(/werkstudent|studentenjob|studentische|working\s+student/i.test(value))return'student';
 return'employment';
}
const unsolicited=(title:string)=>/initiativbewerbung|talent\s*(?:pool|community)|^(?:unsolicited|general|open)\s+application/i.test(title);
function container(anchor:Node,page:URL){
 let selected:Node|null=null;
 for(let node:Node|null|undefined=anchor,depth=0;node&&depth<10;node=node.parent,depth++){
  const ids=new Set(select(node,n=>n.name==='a'&&!!n.attribs?.href).map(n=>roleUrl(n.attribs!.href,page)?.pathname.match(/\/(\d+)\/?$/)?.[1]).filter(Boolean));
  if(ids.size>1)break;
  if(locationNodes(node).length){selected=node;break;}
  if(node.name==='tr')break;
 }
 return selected;
}
function disabled(node:Node){
 for(let n:Node|null|undefined=node,depth=0;n&&depth<3;n=n.parent,depth++)if(hasClass(n,'disabled')||n.attribs?.['aria-disabled']==='true'||n.attribs?.disabled!==undefined)return true;return false;
}
function pageState(document:Node,page:URL,observed:number,numbered=false){
 const regions=select(document,n=>classes(n).some(c=>/pagination|pager/i.test(c)));
 const inside=(node:Node)=>{for(let n:Node|null|undefined=node,depth=0;n&&depth<6;n=n.parent,depth++)if(regions.includes(n))return true;return false;};
 const edge=(n:Node)=>classes(n).some(c=>/^paginationItem(?:First|Last)$/i.test(c))||/^(?:first|last) page$/i.test(n.attribs?.title??'');
 const nextLinks=select(document,n=>n.name==='a'&&!disabled(n)&&!edge(n)&&((n.attribs?.rel??'').split(/\s+/).includes('next')||inside(n)&&(
  classes(n).some(c=>/(?:^|[-_])next(?:[-_]|$)/i.test(c))||hasClass(n.parent??n,'next')||/^(?:next|weiter|nächste(?:\s+seite)?|[›»>])$/i.test(words(n)||n.attribs?.['aria-label']||''))));
 const nexts=new Set<string>();let unresolved=false;
 for(const link of nextLinks){
  const href=link.attribs?.href?.trim();if(!href||href==='#'||/^javascript:/i.test(href)){unresolved=true;continue;}
  const next=new URL(href,page);next.hash='';
  if(next.origin!==page.origin||next.pathname!==page.pathname||next.username||next.password||next.port||next.href===page.href)throw Error('Unapproved SuccessFactors next page');nexts.add(next.href);
 }
 if(numbered&&!nexts.size){
  // Sites without a "next" link: follow the numbered link titled "Page N+1" after the current page.
  const current=select(document,n=>n.name==='a'&&inside(n)&&(hasClass(n,'current-page')||n.attribs?.['aria-current']==='page'))[0];
  const n=Number(current?.attribs?.title?.match(/^Page (\d+)$/)?.[1]);
  const following=Number.isInteger(n)?select(document,a=>a.name==='a'&&inside(a)&&a.attribs?.title===`Page ${n+1}`):[];
  const hrefs=new Set(following.map(a=>a.attribs?.href?.trim()).filter((h):h is string=>!!h&&h!=='#'&&!/^javascript:/i.test(h)));
  if(hrefs.size>1)throw Error('Ambiguous SuccessFactors next page');
  for(const href of hrefs){const next=new URL(href,page);next.hash='';if(next.origin!==page.origin||next.pathname!==page.pathname||next.username||next.password||next.port||next.href===page.href)throw Error('Unapproved SuccessFactors next page');nexts.add(next.href);}
 }
 if(nexts.size>1)throw Error('Ambiguous SuccessFactors next page');
 const labels=regions.map(words),range=labels.map(label=>label.match(/(?:Ergebnisse|Results)?\s*(\d+)\s*[–-]\s*(\d+)\s+(?:von|of)\s+(\d+)/i)).find(Boolean),pages=labels.map(label=>label.match(/(?:Seite|Page)\s+(\d+)\s+(?:von|of)\s+(\d+)/i)).find(Boolean);
 let terminal=false;
 if(range){const start=Number(range[1]),end=Number(range[2]),total=Number(range[3]);if(end<start||end>total||observed!==(total===0?0:end-start+1))throw Error('SuccessFactors pagination count mismatch');terminal=end===total;}
 else if(pages)terminal=observed>0&&Number(pages[1])>0&&Number(pages[1])===Number(pages[2]);
 if(terminal&&(nexts.size||unresolved))throw Error('Contradictory SuccessFactors pagination');
 return{next:[...nexts][0]??null,complete:terminal&&!nexts.size&&!unresolved};
}
export function parseSuccessFactorsList(html:string,url:string,spec:Spec):OfficialListResult{
 if(Buffer.byteLength(html)>2097152)throw Error('SuccessFactors HTML exceeds two-MiB bound');
 const page=pageUrl(url,spec),document=parseDocument(html) as unknown as Node,title=select(document,n=>n.name==='title')[0];
 if(title&&/captcha|access denied|just a moment/i.test(words(title)))throw Error('SuccessFactors source challenge');
 const anchors=select(document,n=>n.name==='a'&&!!n.attribs?.href&&!!roleUrl(n.attribs.href,page));
 const recognized=select(document,n=>n.name==='table'&&n.attribs?.id==='searchresults'||classes(n).some(c=>/^(?:job-tile|jobtile|divtile|searchResults|search-results|results-container)$/i.test(c))).length>0;
 if(!anchors.length&&!recognized)throw Error('SuccessFactors result container not recognized');
 const facts=new Map<string,OfficialListFact>(),observed=new Set<string>();
 for(const anchor of anchors){
  const sourceUrl=roleUrl(anchor.attribs!.href,page)!,sourceId=sourceUrl.pathname.match(/\/(\d+)\/?$/)![1];observed.add(sourceId);
  const row=container(anchor,page);if(!row)throw Error('SuccessFactors row has no separate location field');
  const rawLocations=locationNodes(row).map(n=>n.attribs?.['data-location']??words(n));
  let location:string,country:string|undefined;
  if(spec.scope==='europe'){
   // Each row's own location field; a row naming several different places is skipped rather than guessed.
   const places=rawLocations.map(europeanLocation);
   if(!places.length||places.some(v=>!v)||new Set(places.map(v=>v!.location)).size>1)continue;
   location=places[0]!.location;country=places[0]!.country;
  }else{
   const locations=rawLocations.map(mannheim);
   if(!locations.length||locations.some(v=>!v))continue;
   const specific=locations.filter((v):v is string=>!!v),postals=new Set(specific.filter(v=>v!=='Mannheim'));if(postals.size>1)continue;
   location=[...postals][0]??'Mannheim';
  }
  const titleAnchor=select(row,n=>n.name==='a'&&hasClass(n,'jobTitle-link')&&!!n.attribs?.href&&roleUrl(n.attribs.href,page)?.pathname.match(/\/(\d+)\/?$/)?.[1]===sourceId)[0]??anchor;
  const jobTitle=words(titleAnchor);if(unsolicited(jobTitle))continue;
  const extra=select(row,n=>classes(n).some(c=>/jobtype|job-type|employmenttype|employment-type/i.test(c))).map(words).join(' ');
  const fact:OfficialListFact={sourceId,title:jobTitle,sourceUrl:sourceUrl.href,location,jobCategory:jobCategory(jobTitle,extra),workMode:'unknown',...(country?{country}:{})};
  if(!fact.title||fact.title.length>240||/[\w.+-]+@[\w.-]+/.test(fact.title))throw Error('Invalid SuccessFactors title');
  const prior=facts.get(sourceId);if(prior&&JSON.stringify(prior)!==JSON.stringify(fact))throw Error('Conflicting SuccessFactors duplicate post');facts.set(sourceId,fact);
 }
 return{facts:[...facts.values()],...pageState(document,page,observed.size,spec.scope==='europe')};
}
