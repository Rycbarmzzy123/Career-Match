import {createJobsGet} from "@/lib/server/job-read-handler";
import {licensedJobsGet} from "@/lib/server/licensed-handler";

export const runtime="nodejs";
export const dynamic="force-dynamic";
/** No candidate payload, upstream fetch or visitor-triggered ingestion. */
let privateGet:ReturnType<typeof createJobsGet>|undefined;
export const GET=(request:Request)=>{
  if(process.env.CAREERMATCH_FEED_MODE==='licensed_public')return licensedJobsGet(request);
  if(process.env.CAREERMATCH_FEED_MODE==='legacy_private')return(privateGet??=createJobsGet())(request);
  // Missing startup configuration must never silently select an obsolete data store.
  return Response.json({code:'FEED_MODE_REQUIRED',error:'Job service startup is incomplete. Start CareerMatch with Start-CareerMatch.cmd or pnpm start.'},{status:503,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
};
