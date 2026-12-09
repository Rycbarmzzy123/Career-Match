/** Public-feed bindings are independent of every legacy private registry/grant. */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import type {PublicFeedProvider} from '../public-jobs';
import {officialFeedBindings} from './official-feed-policy';
import {inviteConfigured} from '../invite-access';
export const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
/** A feed blocked (401/403/bot challenge) is retried after this cooldown instead of skipped forever —
 * hosting-provider IPs are commonly challenged by a source's WAF even when the source is otherwise fine. */
export const BLOCKED_RETRY_COOLDOWN_SECONDS=604800;
export function blockedCooldownActive(snapshot:{status:string;checked_at:string}|null|undefined,now=Date.now()){return snapshot?.status==='blocked'&&now-Date.parse(snapshot.checked_at)<BLOCKED_RETRY_COOLDOWN_SECONDS*1000;}
export type FeedBinding={id:string;provider:PublicFeedProvider;country?:string;origin:string;path:string;policy_record_sha256:string;refresh_seconds:number;max_without_success_seconds:number;max_response_bytes:number;enabled:boolean;adapter?:'aldi'|'rewe'|'mvv'|'bilfinger'|'awo'|'bbt'|'dm'|'lidl'|'rossmann'|'successfactors'|'successfactors-europe'|'suedzucker'|'phoenix'|'osapiens'|'daimler-truck'|'th-mannheim-bite'|'dhbw-mannheim-bite'|'zi'|'rnv'|'roche';label?:string;max_pages?:number;job_origin?:string;query?:Record<string,string>;robots_delay_seconds?:number};
export const policyPath=()=>resolve('config/public-feed-policy.reviewed.json');
export function commonPolicyHash(p:any){return digest([p.policy_id,p.common_caps,p.common_public_fields,p.common_exclusions,p.runtime_conditions,p.exclude_from_public]);}
export function licensedFeeds():{feeds:FeedBinding[];key:string;review_after:string|null}{
 try{
  const p=JSON.parse(readFileSync(policyPath(),'utf8')),binding=JSON.parse(readFileSync(resolve('config/licensed-feeds.json'),'utf8'));
  if(p.policy_id!=='LEG-PUBLIC-BETA-API-20261030'||p.decision!=='allow_with_conditions'||binding.common_policy_sha256!==commonPolicyHash(p))throw new Error('Public policy binding changed');
  const feeds=(binding.feeds as FeedBinding[]).filter(f=>{
   const record=p.provider_records.find((r:any)=>r.source_id===f.id);
   return f.enabled&&record?.decision==='allow'&&digest(record)===f.policy_record_sha256&&f.max_response_bytes===(record.max_response_bytes_override??p.common_caps.max_response_bytes)&&record.hosts.includes(new URL(f.origin).hostname)&&record.endpoints.includes(f.path)&&record.methods.includes('GET')&&['himalayas','arbeitnow'].includes(f.provider);
  });
  // Employer career-site, Greenhouse and Lever/Ashby sources were reviewed for local use only. On a hosted
  // site they load only behind the invite-only test gate (owner decision, 8 Nov 2026); never on an open public site.
  const restricted=process.env.CAREERMATCH_SERVING_MODE!=='public_noncommercial'||inviteConfigured();
  const official=restricted?officialFeedBindings():{feeds:[],key:'restricted-off'};feeds.push(...official.feeds);
  const greenhouse=restricted?greenhouseBoardBindings():{feeds:[],key:'restricted-off'},ats=restricted?atsBoardBindings():{feeds:[],key:'restricted-off'};feeds.push(...greenhouse.feeds,...ats.feeds);
  return{feeds,key:digest([binding.common_policy_sha256,feeds,official.key,greenhouse.key,ats.key]),review_after:p.review_controls?.weekly_review_by??null};
 }catch{return{feeds:[],key:'no-reviewed-public-feed',review_after:null};}
}
// Boards are accepted only with a recorded origin: the two discovery runs, or the owner's finance-focused
// addition of 11 Nov 2026 (evidence/data/USER-TEST-RELEASE_2026-11-08/DECISION.md).
// and the owner's London-focused addition of 12 Nov 2026 (same decision record).
const OWNER_ADDITIONS=['OWNER-FINANCE-ADDITION_2026-11-11','OWNER-LONDON-ADDITION_2026-11-12','OWNER-INDUSTRY-ADDITION_2026-11-13'];
const GH_ORIGINS=new Set(['GH-METRO-DISCOVERY_2026-11-05',...OWNER_ADDITIONS]),ATS_RUNS=new Set(['LEVER-ASHBY-METRO-DISCOVERY_2026-11-06',...OWNER_ADDITIONS]);
/**
 * Greenhouse boards found by the one-off GH-METRO discovery (evidence/data/GH-METRO-DISCOVERY_2026-11-05).
 * Local, private project use only: one content=false list read per board per day, minimal facts, no descriptions.
 */
export function greenhouseBoardBindings():{feeds:FeedBinding[];key:string}{
 try{
  const file=JSON.parse(readFileSync(resolve(process.env.CAREERMATCH_GREENHOUSE_BOARDS??'config/greenhouse-boards.json'),'utf8'));
  if(file.version!==1||file.use!=='local_private_project'||!Array.isArray(file.boards)||file.boards.length>400)throw Error('Unsupported Greenhouse board list');
  const feeds:FeedBinding[]=file.boards.filter((b:any)=>b.enabled===true&&/^[a-z0-9][a-z0-9_-]{0,80}$/.test(b.slug)&&typeof b.label==='string'&&b.label.length>0&&b.label.length<=160&&GH_ORIGINS.has(b.discovery)).map((b:any)=>({id:`greenhouse:board:${b.slug}`,provider:'greenhouse',label:b.label,origin:'https://boards-api.greenhouse.io',path:`/v1/boards/${b.slug}/jobs`,policy_record_sha256:digest([file.review_id,b]),refresh_seconds:86400,max_without_success_seconds:172800,max_response_bytes:8388608,enabled:true}));
  return{feeds,key:digest(file)};
 }catch{return{feeds:[],key:'no-greenhouse-boards'};}
}
const ATS_ORIGINS:Record<string,string[]>={lever:['https://api.lever.co','https://api.eu.lever.co'],ashby:['https://api.ashbyhq.com']};
/**
 * Lever and Ashby boards found by the one-off discovery in evidence/data/LEVER-ASHBY-METRO-DISCOVERY_2026-11-06.
 * Same use as the Greenhouse list: local private project, one list read per board per day, minimal facts kept.
 */
export function atsBoardBindings():{feeds:FeedBinding[];key:string}{
 try{
  const file=JSON.parse(readFileSync(resolve(process.env.CAREERMATCH_ATS_BOARDS??'config/ats-boards.json'),'utf8'));
  if(file.version!==1||file.use!=='local_private_project'||!Array.isArray(file.boards)||file.boards.length>600)throw Error('Unsupported ATS board list');
  const feeds:FeedBinding[]=file.boards.filter((b:any)=>b.enabled===true&&['lever','ashby'].includes(b.provider)&&ATS_ORIGINS[b.provider].includes(b.origin)&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/.test(b.slug)&&typeof b.label==='string'&&b.label.length>0&&b.label.length<=160&&ATS_RUNS.has(b.discovery)).map((b:any)=>({id:`${b.provider}:board:${b.slug}`,provider:b.provider,label:b.label,origin:b.origin,path:b.provider==='lever'?`/v0/postings/${b.slug}`:`/posting-api/job-board/${b.slug}`,query:b.provider==='lever'?{mode:'json'}:{includeCompensation:'false'},policy_record_sha256:digest([file.review_id,b]),refresh_seconds:86400,max_without_success_seconds:172800,max_response_bytes:16777216,enabled:true}));
  return{feeds,key:digest(file)};
 }catch{return{feeds:[],key:'no-ats-boards'};}
}
export function publicRuntimeReady(){
 if(process.env.CAREERMATCH_FEED_MODE!=='licensed_public')return false;
 if(process.env.CAREERMATCH_SERVING_MODE==='local_preview'){const hosts=process.argv.flatMap((a,i)=>a==='--hostname'?[i]:[]);return process.env.CAREERMATCH_LOCAL_LAUNCH==='loopback-v1'&&process.argv.includes('start')&&hosts.length===1&&['127.0.0.1','::1'].includes(process.argv[hosts[0]+1]);}
 // Explicit owner-run portable application. Only the independent licensed-feed whitelist is used.
 if(process.env.CAREERMATCH_SERVING_MODE==='standalone')return process.env.CAREERMATCH_STANDALONE_RUN==='1';
 const site=process.env.CAREERMATCH_SITE_URL;
 return process.env.CAREERMATCH_SERVING_MODE==='public_noncommercial'&&!!process.env.CAREERMATCH_OPERATOR_NAME&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.CAREERMATCH_OPERATOR_EMAIL??'')&&!!process.env.CAREERMATCH_OPERATOR_ADDRESS&&!!process.env.CAREERMATCH_HOST_DISCLOSURE&&!!site&&/^https:\/\/[^/]+\/?$/.test(site)&&process.env.CAREERMATCH_PUBLIC_RELEASE_CONFIRMED==='1'&&process.env.CAREERMATCH_PRIVACY_VERIFIED==='1';
}
