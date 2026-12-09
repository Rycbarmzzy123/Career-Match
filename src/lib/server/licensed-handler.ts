import {licensedIndex,LicensedQueryError} from './licensed-index';
import {licensedFeeds,publicRuntimeReady} from './licensed-policy';
import {localRequestContext} from './local-request-context';
import {createReadBudget} from './job-read-handler';
const budget=createReadBudget(Date.now,200,10,16);
export async function licensedJobsGet(request:Request){
 const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'},permit=budget.take();
 if(!permit.ok)return Response.json({code:'RATE_LIMITED',error:'Please retry shortly.'},{status:429,headers:{...headers,'Retry-After':'2'}});
 try{
  if(!publicRuntimeReady())return Response.json({code:'PUBLIC_SETUP_REQUIRED',error:'This public beta is not configured for release yet.'},{status:503,headers});
  const url=new URL(request.url);
  const local=process.env.CAREERMATCH_SERVING_MODE==='local_preview';
  if(local&&!localRequestContext(request))return Response.json({error:'Unavailable request context'},{status:403,headers});
  // Local context already checks Origin against the original Host. NextRequest
  // canonicalizes loopback URLs to localhost, which must not trigger a second denial.
  if(!local&&request.headers.get('origin')&&request.headers.get('origin')!==(process.env.CAREERMATCH_SITE_URL??url.origin).replace(/\/$/,''))return Response.json({error:'Unavailable origin'},{status:403,headers});
  const before=licensedFeeds();if(!before.feeds.length)return Response.json({code:'SOURCE_UNAVAILABLE',error:'No public source is currently enabled.'},{status:503,headers});
  const index=await licensedIndex(),body=JSON.stringify(index.query(url));
  if(licensedFeeds().key!==before.key)return Response.json({error:'Source settings changed. Please reload.'},{status:409,headers});
  if(Buffer.byteLength(body)>262144)return Response.json({error:'This view exceeds the page limit.'},{status:503,headers});
  return new Response(body,{headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
 }catch(e){return Response.json({code:e instanceof LicensedQueryError&&e.status===409?'SNAPSHOT_CHANGED':'INVALID_QUERY',error:e instanceof LicensedQueryError?e.message:'Job data is unavailable.'},{status:e instanceof LicensedQueryError?e.status:503,headers});}finally{permit.release();}
}
