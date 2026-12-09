import {mkdir,readFile,rename,writeFile,unlink} from "node:fs/promises";
import {join} from "node:path";
import type {PublicSnapshot} from "../public-jobs";
import {MAX_INDEX_JOBS,MAX_REGISTERED_SOURCES,publicStorePath} from "./public-registry";

export async function readPublicSnapshot(directory=publicStorePath()):Promise<PublicSnapshot|null>{
  try{
    const text=await readFile(join(directory,"current.json"),"utf8");
    if(Buffer.byteLength(text)>200_000_000)throw new Error("Snapshot byte guard exceeded");
    const data=JSON.parse(text) as PublicSnapshot;
    if(data.version!==1||!Array.isArray(data.jobs)||data.jobs.length>MAX_INDEX_JOBS||!Array.isArray(data.sources)||data.sources.length>MAX_REGISTERED_SOURCES||!Number.isFinite(Date.parse(data.checked_at)))throw new Error("Invalid metadata snapshot");
    return data;
  }catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return null;throw error;}
}
/** One complete representation at a time. No raw source body or candidate state is written. */
export async function writePublicSnapshot(snapshot:PublicSnapshot,directory=publicStorePath()){
  await mkdir(directory,{recursive:true});
  const target=join(directory,"current.json"),temporary=join(directory,`snapshot-${process.pid}-${Date.now()}.tmp`);
  try{await writeFile(temporary,JSON.stringify(snapshot),{encoding:"utf8",mode:0o600});await rename(temporary,target);}
  finally{await unlink(temporary).catch(()=>{});}
}
