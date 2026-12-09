import type {SourceRegistration} from "../public-jobs";
import {readRights,evaluatePermission} from "./source-rights";
export type AcquisitionPermit={allow:boolean;key:string};
/** Trusted local worker configuration, never visitor headers or a URL flag. */
export function acquisitionPermit(source:SourceRegistration,url:string):AcquisitionPermit{
 if(source.ats==="official_html")return{allow:false,key:"one-off source: automatic worker acquisition forbidden"};
 const b=readRights(),local=process.env.CAREERMATCH_SERVING_MODE==="local_preview"&&process.env.CAREERMATCH_LOCAL_WORKER==="local-preview-worker-v1";
 return{allow:local&&evaluatePermission(b,source,"private_acquisition",Date.now(),url).allow,key:b.revision+":"+(b.manifest?.deny_epoch??"missing")};
}
