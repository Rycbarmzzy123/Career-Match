/** Necessary facts from the three exact public Mannheim lists. No transport or source permission is inferred here. */
import {parseDocument} from 'htmlparser2';

export type OfficialListAdapter='aldi'|'rewe'|'mvv';
export type OfficialListFact={sourceId:string;title:string;sourceUrl:string;location:string;jobCategory:string;workMode:'unknown'|'hybrid';country?:string};
export type OfficialListResult={facts:OfficialListFact[];next:string|null;complete:boolean};
type Node={type:string;name?:string;data?:string;attribs?:Record<string,string>;children?:Node[];parent?:Node|null};
const endpoints={aldi:['https://jobs.aldi-sued.de','/go/Jobs-in-Mannheim/8790801/'],rewe:['https://karriere.rewe.de','/jobs/suche'],mvv:['https://www.mvv.de','/karriere/jobportal']} as const;
const clean=(value:string)=>value.normalize('NFKC').replace(/\s+/g,' ').trim();
const text=(node:Node):string=>node.type==='text'?node.data??'':['script','style','noscript'].includes(node.name??'')?'':(node.children??[]).map(text).join(' ');
const words=(node:Node)=>clean(text(node));
const classes=(node:Node)=>node.attribs?.class?.split(/\s+/)??[];
const hasClass=(node:Node,name:string)=>classes(node).includes(name);
function select(root:Node,predicate:(node:Node)=>boolean){
 const found:Node[]=[],stack=[root];let visited=0;
 while(stack.length){const node=stack.pop()!;if(++visited>200000)throw Error('Official list DOM bound exceeded');if(predicate(node))found.push(node);stack.push(...(node.children??[]).slice().reverse());}
 return found;
}
const first=(root:Node,predicate:(node:Node)=>boolean)=>select(root,predicate)[0];
function checkedPage(adapter:OfficialListAdapter,url:string){
 const value=new URL(url),[origin,path]=endpoints[adapter];
 if(value.origin!==origin||value.username||value.password||value.port||value.pathname.replace(/\/$/,'')!==path.replace(/\/$/,''))throw Error('Unapproved official list URL');
 value.hash='';return value;
}
function roleUrl(adapter:OfficialListAdapter,href:string,page:URL){
 const value=new URL(href,page);if(value.origin!==page.origin||value.username||value.password||value.port)throw Error('Official role link host mismatch');
 const pattern=adapter==='aldi'?/^\/Karriere\/job\/[^/]+\/\d+\/?$/:adapter==='rewe'?/^\/jobs\/.+\/[^/]+\.html$/:/^\/karriere\/jobportal\/job\/[^/]+\/?$/;
 if(!pattern.test(value.pathname))throw Error('Unexpected official role link');
 // The observed REWE list adds tracking fields; a factual role identity does not need them.
 if(adapter==='rewe')value.search='';else for(const key of [...value.searchParams.keys()])if(/^utm_/i.test(key))value.searchParams.delete(key);
 value.hash='';return value;
}
function category(title:string){
 if(/duale[snmr]?\s+stud(?:ium|ien)|dual[ -]stud/i.test(title))return'dual_study';
 if(/ausbildung|auszubild|abiturientenprogramm/i.test(title))return'apprenticeship';
 if(/praktik/i.test(title))return'internship';
 if(/werkstudent|studentenjob|studentische/i.test(title))return'student';
 return'employment';
}
const unsolicited=(title:string)=>/^initiativbewerbung\b|\btalent\s*pool\b/i.test(title);
function put(facts:Map<string,OfficialListFact>,fact:OfficialListFact){
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(fact.sourceId)||!fact.title||fact.title.length>240||fact.location.length>500||/[\w.+-]+@[\w.-]+/.test(fact.title+' '+fact.location))throw Error('Invalid official fact fields');
 if(unsolicited(fact.title))return;
 const prior=facts.get(fact.sourceId);if(prior&&JSON.stringify(prior)!==JSON.stringify(fact))throw Error('Conflicting official post identity');
 facts.set(fact.sourceId,fact);
}
function disabled(node:Node){
 for(let n:Node|null|undefined=node,depth=0;n&&depth<3;n=n.parent,depth++)if(n.attribs?.['aria-disabled']==='true'||n.attribs?.disabled!==undefined||hasClass(n,'disabled'))return true;
 return false;
}
function pagination(document:Node,page:URL,observed:number){
 const regions=select(document,n=>classes(n).some(c=>/pagination|pager/.test(c))),inRegion=(node:Node)=>{
  for(let n:Node|null|undefined=node,depth=0;n&&depth<6;n=n.parent,depth++)if(regions.includes(n))return true;return false;
 };
 const links=select(document,n=>n.name==='a'&&!disabled(n)&&((n.attribs?.rel??'').split(/\s+/).includes('next')||inRegion(n)&&(
  classes(n).some(c=>/(?:^|[-_])next(?:$|[-_])/.test(c))||hasClass(n.parent??n,'next')||/^(?:next|weiter|nächste(?:\s+seite)?|[›»>])$/i.test(words(n)||n.attribs?.['aria-label']||''))));
 const nexts=new Set<string>();let unresolved=false;
 for(const link of links){
  const href=link.attribs?.href?.trim();if(!href||href==='#'||/^javascript:/i.test(href)){unresolved=true;continue;}
  const next=new URL(href,page);next.hash='';
  if(next.origin!==page.origin||next.pathname!==page.pathname||next.username||next.password||next.port||next.href===page.href)throw Error('Unapproved or repeated official next page');
  nexts.add(next.href);
 }
 if(nexts.size>1)throw Error('Ambiguous official next page');
 const labels=regions.map(words),range=labels.map(label=>label.match(/(?:Ergebnisse\s*)?(\d+)\s*[–-]\s*(\d+)\s+von\s+(\d+)/i)).find(Boolean);
 const pageLabel=labels.map(label=>label.match(/Seite\s+(\d+)\s+von\s+(\d+)/i)).find(Boolean);
 let terminal=false;
 if(range){
  const start=Number(range[1]),end=Number(range[2]),total=Number(range[3]);
  if(end<start||end>total||observed!==(total===0?0:end-start+1))throw Error('Official pagination count mismatch');
  terminal=end===total;
 }else if(pageLabel)terminal=observed>0&&Number(pageLabel[1])===Number(pageLabel[2])&&Number(pageLabel[1])>0;
 if(terminal&&(nexts.size||unresolved))throw Error('Contradictory official terminal page');
 return{next:[...nexts][0]??null,complete:terminal&&!nexts.size&&!unresolved};
}
function parseAldi(document:Node,page:URL):OfficialListResult{
 const table=first(document,n=>n.name==='table'&&n.attribs?.id==='searchresults');if(!table)throw Error('ALDI result table not recognized');
 const facts=new Map<string,OfficialListFact>(),observed=new Set<string>();
 for(const row of select(table,n=>n.name==='tr')){
  const anchors=select(row,n=>n.name==='a'&&hasClass(n,'jobTitle-link'));if(!anchors.length)continue;
  const links=anchors.map(a=>roleUrl('aldi',a.attribs?.href??'',page));if(new Set(links.map(u=>u.href)).size!==1)throw Error('Conflicting ALDI row links');
  const url=links[0],sourceId=url.pathname.match(/\/(\d+)\/?$/)![1];observed.add(sourceId);
  const field=first(row,n=>n.name==='td'&&hasClass(n,'colLocation'));if(!field)throw Error('ALDI row location missing');
  const location=words(field);
  if(!/^Mannheim(?:[-\p{L} ]*)?(?:,|\s+68\d{3}\b|$)/u.test(location)||!/(?<!\d)68\d{3}(?!\d)/.test(location)||/[;/|]|\bund\b|\boder\b/i.test(location))continue;
  const title=words(anchors[0]);put(facts,{sourceId,title,sourceUrl:url.href,location,jobCategory:category(title),workMode:'unknown'});
 }
 return{facts:[...facts.values()],...pagination(document,page,observed.size)};
}
function reweLocation(anchor:Node){
 const label=words(anchor),postal=[...label.matchAll(/(?<!\d)\d{5}(?!\d)/g)];if(postal.length!==1)return null;
 // The verified list also uses Mannheim/Lindenhof for three city records.
 // Do not generalise a slash into arbitrary second cities (e.g. Ludwigshafen).
 const at=postal[0].index!,after=label.slice(at),match=after.match(/^(68\d{3})\s+Mannheim(?:\/Lindenhof|(?:-[\p{L}]+)*)\b/u);if(!match)return null;
 if(/^\s*(?:[,;/|&+]|und\b|oder\b|and\b)/i.test(after.slice(match[0].length)))return null;
 const field=select(anchor,n=>/location|standort|city/i.test(n.attribs?.class??'')).filter(n=>/(?<!\d)68\d{3}\s+Mannheim/u.test(words(n))).sort((a,b)=>words(a).length-words(b).length)[0];
 if(field&&clean(words(field))!==match[0])return null;
 const titleNode=first(anchor,n=>/^h[1-6]$/.test(n.name??'')||hasClass(n,'job-search__item-title'));
 const title=titleNode?words(titleNode):label.slice(0,at).replace(/(?:Ort|Standort)\s*:\s*$/i,'').trim();
 return{title,location:match[0]};
}
function parseRewe(document:Node,page:URL):OfficialListResult{
 const root=first(document,n=>hasClass(n,'job-search__results-content'));if(!root)throw Error('REWE result container not recognized');
 const anchors=select(root,n=>n.name==='a'&&/^\/jobs\/.+\.html(?:[?#]|$)/.test(n.attribs?.href??'')),facts=new Map<string,OfficialListFact>(),observed=new Set<string>();
 for(const anchor of anchors){
  const url=roleUrl('rewe',anchor.attribs!.href,page),sourceId=url.pathname.split('/').at(-2)!;observed.add(sourceId);
  const fields=reweLocation(anchor);if(!fields)continue;
  put(facts,{sourceId,...fields,sourceUrl:url.href,jobCategory:category(fields.title),workMode:'unknown'});
 }
 return{facts:[...facts.values()],...pagination(document,page,observed.size)};
}
function parseMvv(document:Node,page:URL):OfficialListResult{
 const options=select(document,n=>n.name==='select').map(n=>select(n,x=>x.name==='option').map(x=>[x.attribs?.value??'',words(x)] as const));
 const places=options.find(items=>items.some(([id,label])=>id==='12'&&label==='Mannheim'));if(!places)throw Error('MVV Mannheim location mapping missing');
 const placeMap=new Map(places),facts=new Map<string,OfficialListFact>(),observed=new Set<string>();
 const rows=select(document,n=>n.name==='a'&&hasClass(n,'mvv-jobsuche__job')&&n.attribs?.['data-standort']!==undefined);
 for(const row of rows){
  const url=roleUrl('mvv',row.attribs?.href??'',page),uid=row.attribs?.['data-uid'];if(!uid||!/^\d+$/.test(uid))throw Error('MVV source ID missing');observed.add(uid);
  const ids=clean(row.attribs!['data-standort']).split(/\s*,\s*/).filter(Boolean);if(ids.some(id=>!/^\d+$/.test(id)))throw Error('MVV location IDs malformed');
  if(!ids.includes('12')||ids.some(id=>!['12','62','63'].includes(id)))continue;
  if(ids.some(id=>['62','63'].includes(id)&&!/home\s*-?\s*office/i.test(placeMap.get(id)??'')))throw Error('MVV home-office mapping missing');
  const titleNode=first(row,n=>hasClass(n,'mvv-jobsuche__label'));if(!titleNode)throw Error('MVV job label missing');
  const title=words(titleNode);if(unsolicited(title))continue;
  const reference=first(row,n=>hasClass(n,'mvv-jobsuche__kennziffer')),sourceId=(reference?words(reference):'')||uid;
  put(facts,{sourceId,title,sourceUrl:url.href,location:'Mannheim',jobCategory:category(title),workMode:ids.some(id=>id==='62'||id==='63')?'hybrid':'unknown'});
 }
 return{facts:[...facts.values()],...pagination(document,page,observed.size)};
}
export function parseOfficialList(adapter:OfficialListAdapter,html:string,url:string):OfficialListResult{
 if(Buffer.byteLength(html)>2097152)throw Error('Official HTML exceeds two-MiB parser bound');
 const page=checkedPage(adapter,url),document=parseDocument(html) as unknown as Node;
 const title=first(document,n=>n.name==='title');if(title&&/access denied|just a moment|captcha/i.test(words(title)))throw Error('Official list challenge');
 return adapter==='aldi'?parseAldi(document,page):adapter==='rewe'?parseRewe(document,page):parseMvv(document,page);
}
