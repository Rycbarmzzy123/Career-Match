import {publicRuntimeReady} from '@/lib/server/licensed-policy';
export const dynamic='force-dynamic';
export async function GET(){
 if(!publicRuntimeReady()||process.env.CAREERMATCH_SERVING_MODE==='local_preview')return Response.json({error:'Public operator information is not configured yet.'},{status:503,headers:{'Cache-Control':'no-store'}});
 return Response.json({operator:process.env.CAREERMATCH_OPERATOR_NAME,address:process.env.CAREERMATCH_OPERATOR_ADDRESS,email:process.env.CAREERMATCH_OPERATOR_EMAIL,hosting:process.env.CAREERMATCH_HOST_DISCLOSURE},{headers:{'Cache-Control':'no-store'}});
}
