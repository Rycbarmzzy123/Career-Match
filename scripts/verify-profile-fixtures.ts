/** Offline [SYNTHETIC] PDF extraction check; no browser/network or personal files. */
import { readFile, writeFile } from "node:fs/promises";
import { extractProfile } from "../src/lib/baseline";
import { dateLabel } from "../src/lib/profile-details";

async function main() {
const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
const fixtures = new URL("../../data/synthetic/cvs/RES-002_2026-10-17/", import.meta.url);
const expected = JSON.parse(await readFile(new URL("fixture_expectations.json", fixtures), "utf8"));
const observations = [];
for (const fixture of expected.fixtures) {
  const task=getDocument({data:new Uint8Array(await readFile(new URL(fixture.exact_name+".pdf",fixtures))),useWorkerFetch:false,useWasm:false,disableFontFace:true,verbosity:0});
  try {
    const pdf=await task.promise, pages=[];
    for(let i=1;i<=pdf.numPages;i++) {
      const page=await pdf.getPage(i), content=await page.getTextContent();
      pages.push(content.items.map(item=>"str" in item?item.str+(item.hasEOL?"\n":" "):"").join(""));
    }
    const profile=extractProfile(pages.join("\n"));
    const languages=profile.qualifications.languages.map(l=>({language:l.language,level:l.level}));
    const pass=fixture.language_profile.every((l:{language:string;cefr:string|null})=>languages.some(actual=>actual.language===l.language.toLowerCase()&&actual.level===(l.cefr??null))) && (profile.qualifications.education_entries?.length??0)>0;
    if(!pass)throw new Error("Synthetic PDF extraction expectation mismatch: "+fixture.fixture_id);
    observations.push({fixture_id:fixture.fixture_id,synthetic:true,format:"PDF",pages:pdf.numPages,pass,languages,education:profile.qualifications.education_entries?.map(e=>({school:e.school,dates:dateLabel(e),expected_graduation:e.expected_graduation,gpa:e.gpa,courses_present:!!e.courses})),experience:profile.qualifications.experience_entries?.map(e=>({kind:e.kind,dates:dateLabel(e),content_present:!!e.description})),skill_contexts:profile.qualifications.skills.map(s=>({keyword:s.value,context:s.context}))});
  } finally { await task.destroy(); }
}
await writeFile(new URL("../../evidence/engineering/ENG-007_2026-10-17/pdf-fixture-checks.json",import.meta.url),JSON.stringify({checked_at:new Date().toISOString(),scope:"Offline PDF.js text extraction + profile rules; not browser worker/UI validation",observations},null,2));
console.log("PASS: all five labelled synthetic PDFs parsed offline with expected language levels and education entries.");
}
void main().catch(error=>{console.error(error instanceof Error?error.message:"Offline fixture check failed");process.exitCode=1;});
