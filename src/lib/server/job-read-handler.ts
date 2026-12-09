import {parsePublicQuery,publicIndex,PublicQueryError,SourceAccessError,SourceRefreshRequiredError} from "./public-index";
import {consumerProjection} from "./consumer-projection";
import {localRequestContext} from "./local-request-context";

/** Per-process token/serialization bounds, no IP/user identifier or request-content logs. */
export function createReadBudget(now=Date.now,capacity=1100,perSecond=30,maxConcurrent=32){
  let tokens=capacity,last=now(),active=0;
  return{take(cost=1){const time=now();tokens=Math.min(capacity,tokens+Math.max(0,time-last)*perSecond/1000);last=time;if(active>=maxConcurrent||tokens<cost)return{ok:false as const,retry:Math.max(1,Math.ceil((cost-tokens)/perSecond))};tokens-=cost;active++;let released=false;return{ok:true as const,release(){if(!released){released=true;active--;}}};}};
}
const budget=createReadBudget();
type Reader=ReturnType<typeof publicIndex>;
export function createJobsGet(reader:Reader=publicIndex(),limiter=budget){
  return async(request:Request)=>{
    const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"},permit=limiter.take();
    if(!permit.ok)return Response.json({code:"RATE_LIMITED",error:"Job requests are busy. Please retry shortly."},{status:429,headers:{...headers,"Retry-After":String(permit.retry)}});
    try{
      const url=new URL(request.url),query=parsePublicQuery(url);
      const access=reader.access();
      // Next adds forwarded headers even to direct loopback requests. Check their
      // values after trusted runtime/grant authorization, never their mere presence.
      if(access.runtime.mode==="local_preview"&&!localRequestContext(request))throw new SourceAccessError();
      if(access.runtime.mode!=="local_preview"&&request.headers.get("origin")&&request.headers.get("origin")!==url.origin)return Response.json({code:"ORIGIN_DENIED",error:"This request is not available."},{status:403,headers});
      // Await the shared local disk load on the first request. Never crawl a source here.
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{await Promise.race([reader.ready(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new PublicQueryError("Local job index load timed out",503)),5000);})]);}finally{clearTimeout(timer);}
      const data=consumerProjection(reader.query(query),access),body=JSON.stringify(data);
      // Re-read permissions after projection; no revoked in-flight generation is returned.
      if(reader.access().key!==access.key)throw new SourceAccessError();
      if(Buffer.byteLength(body)>262144)return Response.json({code:"DATA_UNAVAILABLE",error:"This view is temporarily unavailable."},{status:503,headers});
      return new Response(body,{headers:{...headers,"Content-Type":"application/json; charset=utf-8"}});
    }catch(error){const status=error instanceof PublicQueryError?error.status:503,code=error instanceof SourceAccessError?"PERMISSION_UNAVAILABLE":error instanceof SourceRefreshRequiredError?"SOURCE_REFRESH_REQUIRED":status===409?"SNAPSHOT_CHANGED":status===400?"INVALID_QUERY":"DATA_UNAVAILABLE";
      const message=error instanceof SourceAccessError||error instanceof SourceRefreshRequiredError?error.message:status===400?"Use the supported public job filters and page limits.":status===409?"Job data changed. Reload this view or restart the comparison.":"Saved job data is temporarily unavailable; please try again shortly. This is not a zero-job result.";
      return Response.json({code,error:message},{status,headers:{...headers,...(status===503?{"Retry-After":"5"}:{})}});
    }finally{permit.release();}
  };
}
