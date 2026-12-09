import type {SourceRegistration,PublicSourceStatus} from "../public-jobs";
import {sourceEndpoint} from "./ats-adapters";

export {sourceEndpoint};
export function emptyPublicStatus(s:SourceRegistration):PublicSourceStatus{
  return{source_id:s.source_id,employer_id:s.employer_id,registered:true,token:s.slug,company:s.employer_name,source_url:sourceEndpoint(s),status:"unavailable",http_status:null,attempts:0,attempted_at:"",fetched_at:null,validated_at:null,last_success_at:null,input:null,source_total:null,valid:0,unique:0,duplicates:0,invalid:0,current:0,stale:0,complete:false,changes:{added:0,changed:0,removed:[],removals_confirmed:false},excluded:[],warnings:[],error:"Awaiting permitted metadata ingestion",retry_after:null,etag:null,source_cache_control:null,nonprospect:0,prospect:0,in_scope:0,unknown_country:0,outside:0,feature_coverage:0,next_allowed_at:null,blocked:false};
}
