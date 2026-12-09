import {publicRuntimeReady,licensedFeeds} from '@/lib/server/licensed-policy';
import {licensedIndex} from '@/lib/server/licensed-index';
export const dynamic='force-dynamic';
export async function GET() {
 if(process.env.CAREERMATCH_FEED_MODE==='legacy_private')return Response.json({status:'ok'});
 if(process.env.CAREERMATCH_FEED_MODE!=='licensed_public')return Response.json({status:'setup_required',code:'FEED_MODE_REQUIRED'},{status:503});
 if(!publicRuntimeReady())return Response.json({status:'setup_required'},{status:503});
 try{const i=await licensedIndex();return Response.json({status:i.summary.total?'ok':'data_unavailable',jobs:i.summary.total,public_sources:licensedFeeds().feeds.length},{status:i.summary.total?200:503});}catch{return Response.json({status:'data_unavailable'},{status:503});}
}
