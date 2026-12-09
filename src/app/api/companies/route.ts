import {companyDirectory} from '@/lib/server/company-directory';
import {trustedRuntime} from '@/lib/server/source-rights';
import {localRequestContext} from '@/lib/server/local-request-context';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const runtime=trustedRuntime(),headers={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'};
 if(runtime.mode!=='local_preview'||!runtime.loopback||!localRequestContext(request))return Response.json({error:'Directory available only in the local preview.'},{status:403,headers});
 const p=new URL(request.url).searchParams,q=p.get('q')??'',offset=p.get('offset')??'0',limit=p.get('limit')??'50',grade=p.get('grade')??'';
 if(q.length>100||!/^\d{1,6}$/.test(offset)||!/^\d{1,2}$/.test(limit)||Number(limit)<1||Number(limit)>50||!['','live_checked','source_listed','access_restricted'].includes(grade))return Response.json({error:'Invalid bounded directory query.'},{status:400,headers});
 try{return Response.json(companyDirectory(q,Number(offset),Number(limit),grade),{headers});}catch{return Response.json({error:'Directory is temporarily unavailable.'},{status:503,headers});}
}
