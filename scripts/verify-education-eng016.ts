/** Synthetic-only before/after report; never reads a real CV or calls a network service. */
import {readFileSync,writeFileSync} from "node:fs";
import {extractProfile} from "../src/lib/baseline";
const data=JSON.parse(readFileSync("data/synthetic/education-eng016.json","utf8"));
const phase=process.argv[2]==="before"?"before":"after";
const cases=data.cases.map((fixture:{id:string;text:string;expected:Record<string,unknown>[]})=>{
  const actual=extractProfile("[SYNTHETIC]\n"+fixture.text).qualifications.education_entries!;
  return {...fixture,actual,pass:actual.length===fixture.expected.length&&fixture.expected.every((e,i)=>Object.entries(e).every(([k,v])=>actual[i][k as keyof typeof actual[number]]===v))};
});
writeFileSync(`../evidence/engineering/ENG-016_2026-10-22/synthetic-${phase}.json`,JSON.stringify({notice:data.notice,checked_at:new Date().toISOString(),phase,cases},null,2));
console.log(JSON.stringify({phase,passed:cases.filter((c:{pass:boolean})=>c.pass).length,total:cases.length}));
