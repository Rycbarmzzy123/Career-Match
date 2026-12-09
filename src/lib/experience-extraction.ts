import type {ExperienceEntry} from "./profile-details";
import {readCVTiming,withoutCVTiming} from "./cv-dates";
import {cityCountries} from "./city-countries";

/*
 * Experience / project entries from common CV layouts:
 *   "Role | Company | dates"              (pipe or wide PDF column gap)
 *   "Company, City   dates" + "Role"      (header over two lines, either order)
 *   "Role at Company dates" / "Role – Company, City dates"
 *   bullet or sentence lines underneath = description.
 * Role vs organisation is decided by keywords; nothing is invented, and the
 * evidence keeps the literal source lines so the user can correct the fields.
 */
type Row={line:string;section:string};
const L="(?<![\\p{L}])",R="(?![\\p{L}])";
const word=(alternatives:string)=>new RegExp(`${L}(?:${alternatives})${R}`,"iu");
const ROLE=word("intern(?:ship)?|trainee|working student|werkstudent(?:in)?|praktikant(?:in)?|praktikum|summer analyst|analyst|associate|assistant|assistenz|consultant|berater(?:in)?|manager(?:in)?|engineer|ingenieur(?:in)?|developer|entwickler(?:in)?|specialist|spezialist(?:in)?|coordinator|koordinator(?:in)?|officer|accountant|buchhalter(?:in)?|auditor|prüfer(?:in)?|wirtschaftsprüfer(?:in)?|controller(?:in)?|controlling|researcher|tutor(?:in)?|teaching assistant|hiwi|hilfskraft|student assistant|lead|head of|director|direktor(?:in)?|founder|co-founder|gründer(?:in)?|representative|advisor|adviser|sachbearbeiter(?:in)?|mitarbeiter(?:in)?|referent(?:in)?|volunteer|ambassador|cashier|kassierer(?:in)?|teacher|lehrer(?:in)?|designer(?:in)?|scientist|economist|trader|banker|aushilfe|servicekraft|kellner(?:in)?|freelancer|freiberufler(?:in)?|leiter(?:in)?|vorstand|president|präsident(?:in)?|member|mitglied");
const ORG=word("GmbH|gGmbH|mbH|AG|SE|KG|KGaA|OHG|e\\.\\s?V\\.?|Ltd\\.?|Limited|LLP|LLC|Inc\\.?|plc|S\\.\\s?A\\.?|SAS|S\\.?p\\.?A\\.?|B\\.\\s?V\\.?|N\\.\\s?V\\.?|Corp\\.?|Corporation|Co\\.|Group|Gruppe|Bank|Sparkasse|Volksbank|Holding|Partners|Consulting|Capital|Versicherung|Insurance|Investments|Asset Management|Securities|Advisory|Ventures|Labs|Technologies|Solutions|Services|Systems|Software|University|Universität|Universitaet|Hochschule|Institute|Institut|Chair of|Lehrstuhl|Foundation|Stiftung|Ministry|Ministerium|Agency|Agentur|Bundesbank|Deloitte|PwC|KPMG|EY|Ernst\\s*&\\s*Young|McKinsey|BCG|Bain|Accenture|Roland Berger|Oliver Wyman|Goldman Sachs|J\\.?P\\.?\\s?Morgan|Morgan Stanley|Barclays|HSBC|UBS|Allianz|BASF|SAP|Siemens|Bosch|Mercedes-Benz|BMW|Volkswagen|Porsche|Roche|Lidl|Aldi|Amazon|Google|Microsoft|Meta|Apple|Commerzbank|Deutsche Bank|DZ Bank|KfW|ING");
const bulletRE=/^[-•●▪◦‣∙·*–—➢►✓❖]\s*/u;
const labelRE=/^\p{L}[\p{L} &/]{0,24}[:：]\s+\S/u;          // "Tools: Excel" is description, not a header
const clean=(v:string)=>v.trim().replace(/^[,，;；|\s–—-]+|[,，;；|\s–—-]+$/g,"").trim();
const isLocation=(v:string)=>{
  const t=clean(v);
  if(!t||t.split(/\s+/).length>5||ROLE.test(t)||ORG.test(t))return false;
  if(/^(?:remote|hybrid|on-?site|vor ort|homeoffice|home office)$/i.test(t))return true;
  return cityCountries(t).countries.length>0;
};
/** Split a header body into fields: strong separators first, then "City" after a comma. */
function fields(body:string):string[]{
  const strong=body.split(/\s*\|\s*|\s+[–—]\s+|\s+-\s+|\s+(?:at|@|bei)\s+(?=\S)/iu).map(clean).filter(Boolean);
  return strong.flatMap(part=>{
    const pieces=part.split(/\s*,\s*/).map(clean).filter(Boolean);
    if(pieces.length<2)return [part];
    // Keep "Analyst, Corporate Finance" together; split off a trailing location ("Deloitte GmbH, Frankfurt").
    const last=pieces[pieces.length-1];
    if(isLocation(last))return [pieces.slice(0,-1).join(", "),last];
    if(ORG.test(pieces[0])&&ROLE.test(pieces.slice(1).join(" ")))return [pieces[0],pieces.slice(1).join(", ")];
    if(ROLE.test(pieces[0])&&ORG.test(pieces.slice(1).join(" ")))return [pieces[0],pieces.slice(1).join(", ")];
    return [part];
  });
}
type Header={role:string;org:string;unknown:string[]};
function classify(body:string):Header{
  const out:Header={role:"",org:"",unknown:[]};
  for(const part of fields(body)){
    if(isLocation(part))continue;
    // A legal-form suffix wins over a role word inside a company name ("Analyst Partners GmbH").
    const strongOrg=/(?<![\p{L}])(?:GmbH|AG|SE|KG|Ltd\.?|LLP|LLC|Inc\.?|plc|Bank|University|Universität|Chair of|Lehrstuhl)(?![\p{L}])/iu.test(part);
    if(!strongOrg&&ROLE.test(part)&&!out.role)out.role=part;
    else if(ORG.test(part)&&!out.org)out.org=part;
    else if(ROLE.test(part)&&!out.role)out.role=part;
    else out.unknown.push(part);
  }
  return out;
}
const words=(v:string)=>v.split(/\s+/).filter(Boolean).length;
function isDescription(line:string,body:string):boolean{
  if(bulletRE.test(line)||labelRE.test(line))return true;
  const n=words(body);
  return n>12||(n>7&&/[.;]$/.test(body));
}
function kindFor(section:string,role:string,org:string,extra:string):ExperienceEntry["kind"]{
  const text=[role,org,extra].join(" ");
  if(section==="projects"){
    // Same precedence as the original pipe parser: training wording overrides the project type.
    let kind:ExperienceEntry["kind"]="project";
    if(/academic|coursework|seminar/i.test(role||text))kind="academic_project";
    else if(/personal|independent|private|side project/i.test(role||text))kind="personal_project";
    if(/workshop|training|coursework/i.test(org+" "+role))kind="training";
    return kind;
  }
  if(/intern|praktik|trainee|summer analyst/i.test(role||text))return"internship";
  return"employment";
}

export function extractExperienceEntries(rows:readonly Row[],empty:(id:string)=>ExperienceEntry):ExperienceEntry[]{
  const entries:ExperienceEntry[]=[];
  let current:ExperienceEntry|null=null,inDescription=false,hasDate=false,currentSection="",unknown:string[]=[];
  const finish=()=>{
    if(current&&unknown.length){
      // Leftover unlabelled fields: fill the missing side, legacy "Role | Company" order otherwise.
      if(!current.organization&&current.role)current.organization=unknown.shift()!;
      else if(!current.role&&current.organization)current.role=unknown.shift()!;
      else if(!current.role&&!current.organization){
        if(currentSection==="projects"){current.organization=unknown.shift()!;current.role=unknown.shift()??"";}
        else if(unknown.length>=2){current.role=unknown.shift()!;current.organization=unknown.shift()!;}
        else current.organization=unknown.shift()!;
      }
    }
    if(current){current.kind=kindFor(currentSection,current.role,current.organization,current.evidence??"");}
    unknown=[];
  };
  const relevant=rows.map((r,i)=>({...r,i})).filter(r=>r.section==="experience"||r.section==="projects");
  for(let k=0;k<relevant.length;k++){
    const{line,section}=relevant[k];
    if(section!==currentSection){finish();current=null;inDescription=false;hasDate=false;currentSection=section;}
    const timing=readCVTiming(line),dated=!!timing.start;
    const body=clean(withoutCVTiming(line).replace(/\(\s*\)/g," "));
    if(isDescription(line,body)){
      if(current){
        current.evidence=[current.evidence,line].filter(Boolean).join("\n");
        current.description=[current.description,line.replace(bulletRE,"")].filter(Boolean).join("\n");
        inDescription=true;
      }
      continue;
    }
    const header=classify(body);
    const keywords=!!(header.role||header.org);
    const pipe=line.includes("|");
    // Does a dated header line follow shortly (before any bullet)? Then this line opens that entry.
    const datedSoon=()=>{for(let j=k+1;j<Math.min(relevant.length,k+3);j++){const n=relevant[j].line;if(bulletRE.test(n))return false;if(readCVTiming(n).start)return true;}return false;};
    const continues=current&&!inDescription&&!(dated&&hasDate)&&!(header.role&&current.role&&header.org&&current.organization);
    if(continues&&current){
      if(current.role&&current.organization&&!dated&&!keywords){
        // Header already complete: an unlabelled short line is description.
        current.evidence=[current.evidence,line].filter(Boolean).join("\n");
        current.description=[current.description,line].filter(Boolean).join("\n");
        inDescription=true;continue;
      }
      if(header.role&&!current.role)current.role=header.role;else if(header.role)unknown.push(header.role);
      if(header.org&&!current.organization)current.organization=header.org;else if(header.org)unknown.push(header.org);
      unknown.push(...header.unknown);
      if(dated&&!hasDate){current.start=timing.start;current.end=timing.end;current.ongoing=timing.ongoing;hasDate=true;}
      current.evidence=[current.evidence,line].filter(Boolean).join("\n");
      continue;
    }
    if(current&&inDescription&&!dated&&!pipe&&!keywords&&!datedSoon()){
      // A short plain line inside a description block (e.g. "Tools Excel") stays description.
      current.evidence=[current.evidence,line].filter(Boolean).join("\n");
      current.description=[current.description,line].filter(Boolean).join("\n");
      continue;
    }
    if(!body&&!dated)continue;
    finish();
    current={...empty(`experience-${entries.length+1}`),role:header.role,organization:header.org,start:timing.start,end:timing.end,ongoing:timing.ongoing,evidence:line,verification:"text_mention"};
    unknown=[...header.unknown];
    entries.push(current);inDescription=false;hasDate=dated;
  }
  finish();
  // An entry with no role, organisation or date is noise, not experience.
  return entries.filter(e=>e.role||e.organization||e.start).map((e,i)=>({...e,id:`experience-${i+1}`}));
}
