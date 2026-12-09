/** Exact, one-off Scout24 public list projection; raw HTML/DOM is never stored. */
import {createHash} from "node:crypto";
import {parseDocument} from "htmlparser2";
type Node={type:string;name?:string;data?:string;attribs?:Record<string,string>;children?:Node[];parent?:Node|null};
const parser={parseDocument:parseDocument as (html:string)=>Node};
export const SCOUT_SOURCE="official_html:scout24:career-jobs";
export const SCOUT_ENDPOINT="https://www.scout24.com/en/career/jobs";
export type ScoutFact={post_id:string;title:string;location:string|null;url:string;updated_at:null;countries:null;hiring_entity:string|null};
const text=(n:Node):string=>n.type==="text"?n.data??"":['script','style','noscript'].includes(n.name??'')?'':(n.children??[]).map(text).join(' ');
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();
const all=(n:Node,p:(n:Node)=>boolean):Node[]=>[...(p(n)?[n]:[]),...(n.children??[]).flatMap(c=>all(c,p))];
const cls=(n:Node)=>n.attribs?.class??'';
function jobUrl(raw:string){try{const u=new URL(raw,SCOUT_ENDPOINT);if(u.origin!==new URL(SCOUT_ENDPOINT).origin||u.username||u.password)return null;
 const detail=/^\/(?:en\/career|karriere)\/(?:jobs\/[^/]+|job\/[^/]+)/;
 const queryRole=[...u.searchParams].some(([k,v])=>/(?:^job(?:id)?$|\[(?:job|jobid|position|positionid)\]$)/i.test(k)&&/^[A-Za-z0-9_-]{1,80}$/.test(v));
 if(!detail.test(u.pathname)&&!(/^\/(?:en\/career|karriere)\/jobs\/?$/.test(u.pathname)&&queryRole))return null;
 u.hash='';for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k))u.searchParams.delete(k);return u.href;
}catch{return null;}}
function field(n:Node,kind:'location'|'company'){
 const attr=kind==='location'?'data-location':'data-company',explicit=all(n,x=>!!x.attribs?.[attr])[0];if(explicit)return clean(explicit.attribs![attr]);
 const pattern=kind==='location'?/location|standort|workplace/i:/company|employer|hiring-entity|organisation/i;
 const match=all(n,x=>pattern.test(cls(x))&&!!clean(text(x)))[0];if(match)return clean(text(match)).replace(/^(?:location|standort|company|unternehmen)\s*:\s*/i,'');
 const icon=all(n,x=>pattern.test(cls(x))&&!clean(text(x)))[0];if(icon?.parent&&clean(text(icon.parent)).length<160)return clean(text(icon.parent));
 if(kind==='location'){const labelled=all(n,x=>/^(?:location|standort)\s*:/i.test(clean(text(x)))&&clean(text(x)).length<160).sort((a,b)=>text(a).length-text(b).length)[0];if(labelled)return clean(text(labelled)).replace(/^(?:location|standort)\s*:\s*/i,'');}
 const meta=all(n,x=>/meta|info|data/i.test(cls(x))).map(x=>clean(text(x))).find(s=>s.includes('|')&&s.length<250);
 if(meta){const parts=meta.split('|').map(clean);if(parts.length>=2&&/immediately|ab sofort|start|\d{4}/i.test(parts[1]))return kind==='location'?parts[0]:parts[2]??null;}
 const literal=all(n,x=>x.type==='text'&&!!x.data?.includes('|')).map(x=>clean(text(x))).find(s=>{const p=s.split('|').map(clean);return p.length>=3&&/^(?:immediately|ab sofort|start.*|\d{1,2}[./]\d{1,2}[./]\d{4})$/i.test(p[1]);});
 if(literal){const parts=literal.split('|').map(clean);return kind==='location'?parts[0]:parts[2]??null;}
 for(const group of all(n,x=>/meta|info|data/i.test(cls(x)))){const parts=(group.children??[]).filter(x=>x.name==='li'||x.name==='span').map(x=>clean(text(x))).filter(Boolean);if(parts.length>=2&&/^(?:immediately|ab sofort|start)/i.test(parts[1]))return kind==='location'?parts[0]:parts[2]??null;}
 return null;
}
export function scoutDirectivesConflict(headers:Headers,html:string){
 const tdm=headers.get('tdm-reservation');if(tdm&&tdm.trim()!=='0'||headers.get('tdm-policy'))return true;
 if(/noai|noindex|noarchive|nosnippet|none/i.test(headers.get('x-robots-tag')??''))return true;
 const doc=parser.parseDocument(html);return all(doc,n=>n.name==='meta').some(n=>{
  const name=n.attribs?.name?.toLowerCase(),value=n.attribs?.content??'';
  return name==='tdm-policy'||name==='tdm-reservation'&&value!=='0'||name==='robots'&&/noai|noindex|noarchive|none/i.test(value);
 });
}
export function parseScout24List(html:string):ScoutFact[]{
 if(Buffer.byteLength(html)>1048576)throw new Error('HTML list byte cap');
 const doc=parser.parseDocument(html),title=clean(text(all(doc,n=>n.name==='title')[0]??doc));
 if(!/Scout24/i.test(title)||/access denied|just a moment|captcha/i.test(title))throw new Error('Official list identity/challenge failure');
 const anchors=all(doc,n=>n.name==='a'&&!!n.attribs?.href).filter(n=>jobUrl(n.attribs!.href));
 const facts=new Map<string,ScoutFact>(),locationsByUrl=new Map<string,Set<string>>(),entitiesByUrl=new Map<string,Set<string>>();let unresolved=0;
 for(const anchor of anchors){
  const url=jobUrl(anchor.attribs!.href)!;let node:Node|null|undefined=anchor,selected:Node|null=null,name:string|null=null;
  for(let depth=0;node&&depth<8;depth++,node=node.parent){
   const urls=new Set(all(node,n=>n.name==='a'&&!!n.attribs?.href).map(n=>jobUrl(n.attribs!.href)).filter(Boolean));if(urls.size>1)break;
   const headings=all(node,n=>/^h[1-6]$/.test(n.name??'')||/(?:job[^ ]*title|title[^ ]*job|headline|heading|(?:^|\s)h[1-6](?:\s|$))/i.test(cls(n)));
   const candidate=clean(headings.map(text).find(s=>s.trim())??anchor.attribs?.title??text(anchor));
   if(candidate.length<=240&&!/^(?:view|see|show|jobdetails|job details|details|apply|mehr|ansehen)/i.test(candidate)&&(headings.length||field(node,'location'))){selected=node;name=candidate;}
   if(selected&&field(node,'location'))break;
  }
  if(!selected||!name){unresolved++;continue;}
  if(all(selected,n=>n.attribs?.hidden!==undefined||/^(closed|expired|draft)$/i.test(n.attribs?.['data-status']??'')).length)continue;
  if(/^(?:unsolicited|general|open) application|^initiativbewerbung|talent ?pool/i.test(name))continue;
  const location=field(selected,'location'),entity=field(selected,'company');
  if(location&&location.length>500||entity&&entity.length>160||/[\w.+-]+@[\w.-]+/.test(name+' '+location+' '+entity))throw new Error('Unexpected non-job/personal field');
  const fact:ScoutFact={post_id:'link_'+createHash('sha256').update(url).digest('hex').slice(0,32),title:name,location:location||null,url,updated_at:null,countries:null,hiring_entity:entity||null};
  const prior=facts.get(url);
  const locations=locationsByUrl.get(url)??new Set<string>(),entities=entitiesByUrl.get(url)??new Set<string>();
  if(fact.location)locations.add(fact.location);if(fact.hiring_entity)entities.add(fact.hiring_entity);
  locationsByUrl.set(url,locations);entitiesByUrl.set(url,entities);
  if(prior){
   // Desktop/mobile variants may repeat the same genuine role link. Preserve
   // source-supplied locations; never infer an employer from conflicting labels.
   facts.set(url,{...prior,location:[...locations].join('; ')||null,hiring_entity:entities.size===1?[...entities][0]:null});
  }else facts.set(url,fact);
 }
 if(unresolved)throw new Error('Published role links not fully projected; not a zero/removal result');
 if(!facts.size)throw new Error('No positively parsed role cards; not a measured zero');
 return [...facts.values()];
}
