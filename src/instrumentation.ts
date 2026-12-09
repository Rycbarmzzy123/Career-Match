/** Coarse startup diagnostics only; no request/header/env dump or candidate data. */
export async function register(){
 if(process.env.NEXT_RUNTIME!=='nodejs')return;
 if(process.env.CAREERMATCH_FEED_MODE==='licensed_public'){const{licensedFeeds}=await import('./lib/server/licensed-policy');console.info(JSON.stringify({event:'licensed_local_runtime_start',at:new Date().toISOString(),pid:process.pid,mode:process.env.CAREERMATCH_SERVING_MODE,licensed_sources:licensedFeeds().feeds.length,legacy_private_sources:0}));return;}
 const {readRights,servingAccess,trustedRuntime}=await import('./lib/server/source-rights');
 const {readRegistry}=await import('./lib/server/public-registry');
 const runtime=trustedRuntime(),rights=readRights();
 console.info(JSON.stringify({event:'permission_runtime_start',at:new Date().toISOString(),pid:process.pid,mode:runtime.mode,loopback:runtime.loopback,local_marker:process.env.CAREERMATCH_LOCAL_LAUNCH==='loopback-v1',argv_has_start:process.argv.includes('start'),verified_proofs:rights.validEvidence.size,private_serving_sources:servingAccess(readRegistry(),rights,runtime).allowed.length}));
}
