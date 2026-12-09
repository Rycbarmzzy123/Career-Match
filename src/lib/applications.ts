/** Job-application tracker kept in this browser's localStorage. Never sent to the server. */
import {useSyncExternalStore} from "react";

export const APPLICATION_STATUSES=["to_apply","applied","interview","offer","rejected","withdrawn"] as const;
export type ApplicationStatus=typeof APPLICATION_STATUSES[number];
export type ApplicationRecord={
  id:string;
  /** Index job id when added from matches; null for jobs the user found elsewhere. */
  job_id:string|null;
  title:string;company:string;location:string|null;url:string|null;source:string|null;
  status:ApplicationStatus;
  /** Calendar dates as YYYY-MM-DD (local), timestamps as ISO strings. */
  applied_on:string|null;follow_up_on:string|null;notes:string;
  /** Application deadline and next interview, both optional local dates. */
  deadline_on:string|null;interview_on:string|null;
  added_at:string;updated_at:string;
};
export type JobLike={job_id:string;title:string;company:string;location:string|null;source_url:string;source:string};

export const STORAGE_KEY="careermatch.applications.v1";
export const MAX_RECORDS=5000;
const LIMITS={title:240,company:160,location:500,url:1800,notes:2000,source:40};
const DATE=/^\d{4}-\d{2}-\d{2}$/;

export function todayISO(now=new Date()){
  const y=now.getFullYear(),m=String(now.getMonth()+1).padStart(2,"0"),d=String(now.getDate()).padStart(2,"0");
  return`${y}-${m}-${d}`;
}
/** Only http(s) links are kept; anything else (javascript:, data:, relative) becomes null. */
export function safeUrl(value:unknown):string|null{
  if(typeof value!=="string"||!value.trim())return null;
  try{const url=new URL(value.trim());return(url.protocol==="https:"||url.protocol==="http:")&&!url.username&&!url.password?url.href.slice(0,LIMITS.url):null;}catch{return null;}
}
const str=(v:unknown,max:number)=>typeof v==="string"?v.slice(0,max):"";
const date=(v:unknown)=>typeof v==="string"&&DATE.test(v)&&Number.isFinite(Date.parse(v))?v:null;
const iso=(v:unknown,fallback:string)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?v:fallback;

/** Repairs or drops a stored record; never throws. */
export function sanitizeRecord(raw:unknown):ApplicationRecord|null{
  if(!raw||typeof raw!=="object")return null;
  const r=raw as Record<string,unknown>,now=new Date().toISOString();
  const id=str(r.id,80),title=str(r.title,LIMITS.title).trim(),company=str(r.company,LIMITS.company).trim();
  if(!id||(!title&&!company))return null;
  const status=(APPLICATION_STATUSES as readonly string[]).includes(r.status as string)?r.status as ApplicationStatus:"to_apply";
  return{id,job_id:typeof r.job_id==="string"&&r.job_id?r.job_id.slice(0,300):null,title,company,location:str(r.location,LIMITS.location).trim()||null,url:safeUrl(r.url),source:str(r.source,LIMITS.source)||null,status,applied_on:date(r.applied_on),follow_up_on:date(r.follow_up_on),deadline_on:date(r.deadline_on),interview_on:date(r.interview_on),notes:str(r.notes,LIMITS.notes),added_at:iso(r.added_at,now),updated_at:iso(r.updated_at,now)};
}
export function parseStored(text:string|null):ApplicationRecord[]{
  if(!text)return[];
  try{
    const data=JSON.parse(text);const rows=Array.isArray(data?.records)?data.records:[];
    const seen=new Set<string>(),out:ApplicationRecord[]=[];
    for(const row of rows.slice(0,MAX_RECORDS)){const rec=sanitizeRecord(row);if(rec&&!seen.has(rec.id)){seen.add(rec.id);out.push(rec);}}
    return out;
  }catch{return[];}
}

const newId=()=>typeof crypto!=="undefined"&&"randomUUID" in crypto?crypto.randomUUID():`app-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export function recordFromJob(job:JobLike,status:ApplicationStatus,now=new Date()):ApplicationRecord{
  const stamp=now.toISOString();
  return{id:newId(),job_id:job.job_id,title:job.title.slice(0,LIMITS.title),company:job.company.slice(0,LIMITS.company),location:job.location?.slice(0,LIMITS.location)??null,url:safeUrl(job.source_url),source:job.source.slice(0,LIMITS.source),status,applied_on:status==="to_apply"?null:todayISO(now),follow_up_on:null,deadline_on:null,interview_on:null,notes:"",added_at:stamp,updated_at:stamp};
}
/** Moving to "applied" (or later) fills today's date once; moving back to "to apply" keeps the user's date. */
export function applyPatch(rec:ApplicationRecord,patch:Partial<Omit<ApplicationRecord,"id"|"added_at">>,now=new Date()):ApplicationRecord{
  const next=sanitizeRecord({...rec,...patch,id:rec.id,added_at:rec.added_at,updated_at:now.toISOString()})??rec;
  if(patch.status&&patch.status!=="to_apply"&&!next.applied_on&&!("applied_on" in patch))next.applied_on=todayISO(now);
  return next;
}

const CSV_HEADERS=["Title","Company","Location","Status","Applied on","Deadline","Interview","Follow up on","Notes","Official URL","Source","Added at"] as const;
/** Licensed-feed rows export only the user's own fields plus the source link (reviewed source terms). */
export const LICENSED_SOURCES=["himalayas","arbeitnow","jooble","reed","adzuna","greenhouse","lever","ashby"];
/** Spreadsheet-safe CSV: quoted fields, and formula-leading values are neutralised. */
export function toCSV(records:ApplicationRecord[],statusLabel:(s:ApplicationStatus)=>string=s=>s){
  const cell=(v:string|null)=>{let s=v??"";if(/^[=+\-@\t\r]/.test(s))s="'"+s;return`"${s.replace(/"/g,'""')}"`;};
  const rows=records.map(r=>{const licensed=LICENSED_SOURCES.includes(r.source??"");return[licensed?"":r.title,licensed?"":r.company,licensed?"":r.location,statusLabel(r.status),r.applied_on,r.deadline_on,r.interview_on,r.follow_up_on,r.notes,r.url,r.source,r.added_at].map(cell).join(",");});
  return"﻿"+[CSV_HEADERS.map(h=>cell(h)).join(","),...rows].join("\r\n")+"\r\n";
}

// ---- Store: one in-memory copy per tab, persisted to localStorage, synced across tabs. ----
type Snapshot={records:ApplicationRecord[];persistent:boolean};
const EMPTY:Snapshot={records:[],persistent:true};
let state:Snapshot|null=null;
const listeners=new Set<()=>void>();
function storage():Storage|null{try{return typeof window==="undefined"?null:window.localStorage;}catch{return null;}}
function read():Snapshot{
  const s=storage();if(!s)return{records:[],persistent:false};
  try{return{records:parseStored(s.getItem(STORAGE_KEY)),persistent:true};}catch{return{records:[],persistent:false};}
}
function current():Snapshot{return state??=read();}
function commit(records:ApplicationRecord[]){
  let persistent=true;
  try{const s=storage();if(!s)throw new Error("no storage");s.setItem(STORAGE_KEY,JSON.stringify({version:1,records}));}catch{persistent=false;}
  state={records,persistent};listeners.forEach(l=>l());
}
function subscribe(listener:()=>void){
  listeners.add(listener);
  const onStorage=(e:StorageEvent)=>{if(e.key===STORAGE_KEY||e.key===null){state=read();listeners.forEach(l=>l());}};
  if(typeof window!=="undefined")window.addEventListener("storage",onStorage);
  return()=>{listeners.delete(listener);if(typeof window!=="undefined")window.removeEventListener("storage",onStorage);};
}

export const applicationStore={
  get:()=>current().records,
  /** Adds jobs not yet tracked (matched by job_id); returns how many were added. */
  addJobs(jobs:JobLike[],status:ApplicationStatus):number{
    const records=current().records,known=new Set(records.map(r=>r.job_id).filter(Boolean));
    const fresh=jobs.filter(j=>!known.has(j.job_id)&&(known.add(j.job_id),true)).map(j=>recordFromJob(j,status));
    const room=Math.max(0,MAX_RECORDS-records.length),added=fresh.slice(0,room);
    if(added.length)commit([...added,...records]);
    return added.length;
  },
  addManual(input:{title:string;company:string;location?:string;url?:string;status:ApplicationStatus;applied_on?:string|null;deadline_on?:string|null;notes?:string}):ApplicationRecord|null{
    if(current().records.length>=MAX_RECORDS)return null;
    const stamp=new Date().toISOString();
    const rec=sanitizeRecord({id:newId(),job_id:null,title:input.title,company:input.company,location:input.location,url:input.url,source:"manual",status:input.status,applied_on:input.applied_on??(input.status==="to_apply"?null:todayISO()),follow_up_on:null,deadline_on:input.deadline_on??null,interview_on:null,notes:input.notes??"",added_at:stamp,updated_at:stamp});
    if(rec)commit([rec,...current().records]);
    return rec;
  },
  update(id:string,patch:Partial<Omit<ApplicationRecord,"id"|"added_at">>){commit(current().records.map(r=>r.id===id?applyPatch(r,patch):r));},
  /** Sets one status on all records for these job ids (adding missing ones). */
  setStatusForJobs(jobs:JobLike[],status:ApplicationStatus){
    const ids=new Set(jobs.map(j=>j.job_id)),records=current().records;
    const updated=records.map(r=>r.job_id&&ids.has(r.job_id)?applyPatch(r,{status}):r);
    const known=new Set(records.map(r=>r.job_id)),fresh=jobs.filter(j=>!known.has(j.job_id)).map(j=>recordFromJob(j,status));
    commit([...fresh.slice(0,Math.max(0,MAX_RECORDS-records.length)),...updated]);
  },
  remove(id:string){commit(current().records.filter(r=>r.id!==id));},
  clear(){commit([]);},
};
/** React binding. Server render sees an empty list; the client reads storage after hydration. */
export function useApplications(){
  const snap=useSyncExternalStore(subscribe,current,()=>EMPTY);
  return{records:snap.records,persistent:snap.persistent,...applicationStore};
}
/** Test hook: forget the cached copy so the next read hits storage again. */
export function resetApplicationStoreForTests(){state=null;}
