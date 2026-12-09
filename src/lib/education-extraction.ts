import type {EducationEntry} from "./profile-details";
import {keywordLanguage} from "./language-keywords";
import {readCVTiming,withoutCVTiming} from "./cv-dates";

// Recognition of source wording, not an accreditation/qualification-equivalence service.
const award=/(?<![\p{L}])(?:(?:[BM]\s*\.?\s*(?:Sc|Eng|A)|Ph\s*\.?\s*D|MBA)(?:\.(?=\p{L})|\.?(?!\p{L}))|(?:Bachelor|Master|Diplom(?:\s*\(FH\))?|Magister|Staatsexamen|Certificate|Diploma)(?!\p{L}))|学士|學士|硕士|碩士|博士/iu;
const institution=/(?<!\p{L})(?:University|Universität|Universitaet|Universidad|Universidade|Université|Universite|Università|Universita|Universiteit|Universitet|Uniwersytet|Univerzita|Fachhochschule|Hochschule|Hogeschool|Högskola|Politecnico|Polytechnic|École|Ecole|College|Institute|Institut|Academy|Akademie|School|Learning Cent(?:re|er)|Training Cent(?:re|er)|Bildungszentrum)(?!\p{L})|大学|大學|学院|學院/iu;
// Well-known schools usually written by acronym alone (literal names are kept, never expanded).
const knownSchool=/^(?:WHU|ESCP|ESSEC|HEC(?:\s+\p{Lu}\p{L}+)?|INSEAD|IESE|LSE|LBS|EBS|HHL|EDHEC|SKEMA|NEOMA|Bocconi|ETH(?:\s+Z(?:ü|u)rich)?|EPFL|KIT|RWTH(?:\s+Aachen)?|LMU(?:\s+M(?:ü|u)nchen)?|TUM|NUS|NTU|HKU|HKUST|CUHK|Sciences\s+Po)(?![\p{L}])/u;
const abbreviation=/^(?:[Uu][Nn][Ii](?:[Vv])?\.?\s+(?=\p{L})|(?:FH|HAW|TU|TH|UAS)\s+(?=\p{Lu}))/u;
// Course/focus/thesis text that often sits on the same line as a school or degree (PDF lines merge).
const courseClause=/(?:^|[\s,;|，；]+)(?:(?:relevant|key|core|selected|main|major|elective)\s+)?(?:courses?|coursework|modules?|subjects?)\s*[:：]|(?:^|[\s,;|，；]+)(?:Schwerpunkte?|Vertiefung(?:en)?|Hauptfächer|Studienschwerpunkte?|Thesis|Bachelor(?:'s)?\s+thesis|Master(?:'s)?\s+thesis|Bachelorarbeit|Masterarbeit|Abschlussarbeit|Focus|Specialis(?:ation|ing)|Specializ(?:ation|ing)|Concentration)\s*[:：]|(?:^|[\s,;|，；]+)(?:主修课程|主要课程|课程|主修課程|主要課程|課程)\s*[:：]/iu;
const schoolLabel=/^(?:School(?:\s*\/\s*Institution)?|Institution|University|College|学校|學校|院校|毕业院校|畢業院校|Hochschule|Universität|Universitaet|Fachhochschule)\s*[:：]\s*/i;
const awardLabel=/^(?:Degree(?:\s*\/\s*Qualification)?|Qualification|Abschluss|Studienabschluss|学位|學位|学历|學歷)\s*[:：]\s*/i;
const courseRE=/(?:\b(?:academic focus|coursework(?: includes)?|(?:relevant|key|core|selected|main|major|elective)\s+(?:courses?|modules?|subjects?)|courses|modules|Module|Hauptfächer|Schwerpunkte?|Studienschwerpunkte?|Vertiefung(?:en)?|Focus|Specialis(?:ation|ing)|Specializ(?:ation|ing)|Concentration)\b\s*:?\s+|(?:主修课程|主要课程|课程|主修課程|主要課程|課程)\s*[:：]\s*)(.+)/iu;
// A GPA field at a line/column start keeps its literal value; one inside a sentence keeps the number only.
const gpaFieldRE=/(?:^|\|)\s*(?:GPA|CGPA|Grade point average|Notendurchschnitt|Abschlussnote|Final grade|平均成绩|平均成績)\s*[:：=]?\s*(.+?)(?=\s*\|\s*(?:courses?|modules?|school|degree|qualification|课程|課程)\s*[:：]|$)/i;
const gpaInlineRE=/(?:[,;，；]|\s)\s*(?:GPA|CGPA|Grade point average|Notendurchschnitt|Abschlussnote|Final grade|平均成绩|平均成績)\s*[:：=]?\s*(\d[\d.,]*(?:\s*\/\s*\d[\d.,]*)?(?:\s*\([^)]*\))?)/u;
const gpaRE={exec:(line:string)=>line.match(gpaFieldRE)??line.match(gpaInlineRE)};
const info=/^(?:GPA|CGPA|Grade point average|Final grade|Note|Abschlussnote|Notendurchschnitt|courses?|coursework|(?:relevant|key|core|selected|main|major|elective)\s+(?:courses?|modules?|subjects?|coursework)|academic focus|modules?|subjects?|major|minor|Schwerpunkte?|Studienschwerpunkte?|Vertiefung(?:en)?|Hauptfächer|Fachrichtung|Fakultät|Fachbereich|Department|Faculty|School of|Thesis|Bachelor(?:'s)? thesis|Master(?:'s)? thesis|Bachelorarbeit|Masterarbeit|Abschlussarbeit|Focus|Specialis(?:ation|ing)|Specializ(?:ation|ing)|Concentration|Honou?rs|Degree in progress|Expected|Voraussichtlich|Voraussichtlicher Abschluss|预计毕业|預計畢業|主修|专业|專業|课程|課程|平均成绩|平均成績)(?=\s|[:：]|$)/iu;
const clean=(value:string)=>value.trim().replace(/^[,，;；|\s–—-]+|[,，;；|\s–—-]+$/g,"").trim();
const hasLetters=(value:string)=>/\p{L}/u.test(value);
function schoolName(value:string,explicit=false):boolean {
  if(!hasLetters(value)||keywordLanguage(value)||info.test(value)||/^(?:University|Universität|Universitaet|Hochschule|Fachhochschule|School|College|Institute|Academy|Uni\.?|FH|HAW|TU|TH|UAS)$/i.test(value))return false;
  return explicit||abbreviation.test(value)||knownSchool.test(value)||institution.test(value);
}
/** Text before a mid-line course/focus/thesis label; the rest is metadata, not a name. */
function beforeCourses(value:string):string {
  const m=value.match(courseClause);
  return m&&m.index!==undefined?value.slice(0,m.index):value;
}
function qualification(value:string,explicit=false):boolean {
  return !!value&&hasLetters(value)&&!keywordLanguage(value)&&!info.test(value)&&(!schoolName(value)||award.test(value))&&(explicit||award.test(value));
}
type Row={line:string;section:string};
/** One source-backed award/institution per entry; unknown columns never use positional guesses. */
export function extractEducationEntries(rows:readonly Row[],empty:(id:string)=>EducationEntry):EducationEntry[] {
  const entries:EducationEntry[]=[];
  let current:EducationEntry|null=null,pending:string[]=[];
  const append=(entry:EducationEntry,line:string)=>{entry.evidence=[entry.evidence,line].filter(Boolean).join("\n");};
  const metadata=(entry:EducationEntry,line:string)=>{
    const timing=readCVTiming(line);
    if(timing.start)entry.start=timing.start;
    if(timing.end&&!entry.ongoing)entry.end=timing.end;
    if(timing.ongoing){entry.ongoing=true;entry.end="";}
    if(timing.expected_graduation)entry.expected_graduation=timing.expected_graduation;
    const courses=line.match(courseRE);if(courses)entry.courses=[entry.courses,courses[1]].filter(Boolean).join("\n");
    const gpa=gpaRE.exec(line);if(gpa)entry.gpa=gpa[1].trim();
  };
  for(const{line,section}of rows){
    if(section!=="education"){current=null;pending=[];continue;}
    const timing=readCVTiming(line);
    // Strip course/focus text and a trailing GPA before looking for names.
    const body=clean(beforeCourses(withoutCVTiming(line)).replace(/(?:^|[,;|，；]|\s)\s*(?:GPA|CGPA|Grade point average|Notendurchschnitt|Abschlussnote|Final grade)\s*[:：=]?\s*\d[\d.,]*(?:\s*\/\s*\d[\d.,]*)?(?:\s*\([^)]*\))?/giu," "));
    if(!body||/^(?:Dates?|Zeitraum|时间|時間)\s*[:：]?$/i.test(body)){
      if(current&&timing.start&&current.start&&timing.start!==current.start){current=null;pending=[];}
      if(current){append(current,line);metadata(current,line);}else pending.push(line);
      continue;
    }
    if(info.test(line)){
      if(current){append(current,line);metadata(current,line);}else pending.push(line);
      continue;
    }
    // Explicit field delimiters take precedence over punctuation inside names/subjects.
    const pipe=body.includes("|"),dash=/\s+[–—-]\s+/.test(body);
    // Fragments without letters or digits (a stray "." after a removed date) are not fields.
    const parts=(pipe?body.split(/\s*\|\s*/):dash?body.split(/\s+[–—-]\s+/):body.split(/[,，;；]/)).map(clean).filter(part=>/[\p{L}\p{N}]/u.test(part));
    const schools:string[]=[],qualifications:string[]=[];
    for(const part of parts){
      if(info.test(part))continue;
      const labelledSchool=schoolLabel.test(part),labelledAward=awardLabel.test(part);
      const value=clean(part.replace(schoolLabel,"").replace(awardLabel,""));
      if(labelledSchool){if(schoolName(value,true)&&!award.test(value))schools.push(value);continue;}
      if(labelledAward){if(qualification(value,true))qualifications.push(value);continue;}
      const match=value.match(award);
      if(match&&schoolName(value)){
        if(/学士|學士|硕士|碩士|博士/u.test(match[0])){
          const chinese=value.match(/^(.*?(?:大学|大學|学院|學院))\s+(.+)$/u);
          if(chinese&&qualification(chinese[2])){schools.push(chinese[1]);qualifications.push(chinese[2]);}
          continue;
        }
        // An institution followed by a distinct award token is an unambiguous split.
        const index=match.index??0,left=clean(value.slice(0,index)),right=clean(value.slice(index));
        if(index>0&&schoolName(left)){schools.push(left);qualifications.push(right);}
        // Award-first text with no delimiter has no safe school-name boundary.
        continue;
      }
      if(schoolName(value))schools.push(value);
      else if(qualification(value))qualifications.push(value);
    }
    const uniqueSchools=[...new Set(schools)],uniqueAwards=[...new Set(qualifications)];
    const ambiguousComma=!pipe&&!dash&&parts.length>1&&(uniqueSchools.length>0||uniqueAwards.length>0)&&parts.some(part=>!info.test(part)&&!schoolName(part)&&!qualification(part)&&!schoolLabel.test(part)&&!awardLabel.test(part));
    if(ambiguousComma){
      // An unlabelled comma fragment could belong to a campus, subject or city.
      // Retain an editable evidence row rather than silently truncating either name.
      const entry={...empty(`education-${entries.length+1}`),verification:"text_mention" as const};
      for(const prior of pending){append(entry,prior);metadata(entry,prior);}
      append(entry,line);metadata(entry,line);entries.push(entry);current=null;pending=[];continue;
    }
    const school=uniqueSchools.length===1?uniqueSchools[0]:"",degree=uniqueAwards.length===1?uniqueAwards[0]:"";
    if(!school&&!degree){if(current){append(current,line);metadata(current,line);}else pending.push(line);continue;}
    const complete=!!(current?.school&&current?.qualification);
    if(!current||(school&&current.school&&(school!==current.school||complete))||(degree&&current.qualification&&(degree!==current.qualification||complete))){
      current={...empty(`education-${entries.length+1}`),evidence:null,verification:"text_mention"};entries.push(current);
      for(const prior of pending){append(current,prior);metadata(current,prior);}pending=[];
    }
    if(school)current.school=school;
    if(degree)current.qualification=degree;
    append(current,line);metadata(current,line);
  }
  return entries;
}
