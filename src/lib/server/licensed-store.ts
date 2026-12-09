import {readFile,writeFile,mkdir,rename,unlink,open} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {LicensedJob} from './licensed-posts';
import {digest,type FeedBinding} from './licensed-policy';
export type LocationExclusion={checked_at:string;kind:'multi'|'unknown';source_id:string;post_id:string;title:string;source_url:string;location:string;expires_at?:string|null};
export type FeedSnapshot={version:1;feed_id:string;policy_record_sha256:string;checked_at:string;last_success_at:string|null;complete:boolean;status:'current'|'partial'|'unavailable'|'blocked'|'rate_limited';http_status:number|null;next_check_at:string;requests:number;received:number;duplicates:number;invalid:number;last_request_at?:string;location_exclusions?:LocationExclusion[];diagnostic?:{stage:string;code:string;content_type?:string|null;content_length?:string|null};jobs:LicensedJob[]};
export const licensedStore=()=>resolve(process.env.CAREERMATCH_PUBLIC_FEED_STORE??'.public-jobs');
export const feedFile=(feed:Pick<FeedBinding,'id'>,dir=licensedStore())=>join(dir,digest(feed.id)+'.json');
export async function licensedBlobStore(){const {getStore}=await import('@netlify/blobs');return getStore({name:'careermatch-public-jobs',consistency:'strong'});}
export async function readFeed(feed:FeedBinding,dir=licensedStore()):Promise<FeedSnapshot|null>{
 try{const blob=process.env.CAREERMATCH_STORAGE_DRIVER==='netlify_blobs',text=blob?JSON.stringify(await(await licensedBlobStore()).get(digest(feed.id),{type:'json'})):await readFile(feedFile(feed,dir),'utf8');if(Buffer.byteLength(text)>80000000)throw new Error('Feed store byte limit');const data=JSON.parse(text) as FeedSnapshot;
  if(data.version!==1||data.feed_id!==feed.id||data.policy_record_sha256!==feed.policy_record_sha256||!Array.isArray(data.jobs)||data.jobs.length>50000)throw new Error('Feed store binding/schema mismatch');
  return data;
 }catch{return null;}
}
export async function writeFeed(feed:FeedBinding,data:FeedSnapshot,dir=licensedStore()){
 if(process.env.CAREERMATCH_STORAGE_DRIVER==='netlify_blobs'){await(await licensedBlobStore()).setJSON(digest(feed.id),data);return;}
 await mkdir(dir,{recursive:true});const file=feedFile(feed,dir),tmp=file+'.'+process.pid+'.tmp';
 try{await writeFile(tmp,JSON.stringify(data),{encoding:'utf8',mode:0o600});await rename(tmp,file);}finally{await unlink(tmp).catch(()=>{});}
}
/** Shared by the Node worker and manual refresh. Live or uninspectable owners keep their lock. */
export async function withFeedRefresh(feed:FeedBinding,run:()=>Promise<FeedSnapshot>):Promise<FeedSnapshot>{
 // The optional hosted background function uses its own durable atomic daily claim.
 if(process.env.CAREERMATCH_STORAGE_DRIVER==='netlify_blobs')return run();
 const dir=licensedStore(),file=join(dir,'ingest-'+digest(feed.id)+'.lock');await mkdir(dir,{recursive:true});let handle;
 for(let attempt=0;attempt<2;attempt++){
  try{handle=await open(file,'wx');break;}catch(e){
   if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;
   let stale=false;try{const owner=JSON.parse(await readFile(file,'utf8'));if(Number.isSafeInteger(owner.pid)&&owner.pid>0){try{process.kill(owner.pid,0);}catch(error){stale=(error as NodeJS.ErrnoException).code==='ESRCH';}}}catch{}
   if(stale&&attempt===0){await unlink(file).catch(()=>{});continue;}
   return await readFeed(feed)??{version:1,feed_id:feed.id,policy_record_sha256:feed.policy_record_sha256,checked_at:new Date().toISOString(),last_success_at:null,complete:false,status:'unavailable',http_status:null,next_check_at:new Date(Date.now()+60000).toISOString(),requests:0,received:0,duplicates:0,invalid:0,jobs:[],diagnostic:{stage:'refresh_lock',code:'REFRESH_IN_PROGRESS'}};
  }
 }
 if(!handle)throw Error('Could not acquire source refresh lock');const token=randomUUID();await handle.writeFile(JSON.stringify({pid:process.pid,token,started_at:new Date().toISOString()}));await handle.close();
 try{return await run();}finally{try{const owner=JSON.parse(await readFile(file,'utf8'));if(owner.token===token)await unlink(file);}catch{}}
}
