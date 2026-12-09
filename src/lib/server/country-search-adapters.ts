/** Prepared server-only request shapes. No provider is enabled without a real key and reviewed binding. */
import {PILOTS,type PilotId} from '../pilot-cities';
export function countrySearchRequest(provider:'jooble'|'reed'|'adzuna',pilot:PilotId,page:number,secret:{key:string;appId?:string}){
 const p=PILOTS.find(p=>p.id===pilot)!;
 if(!secret.key||!Number.isSafeInteger(page)||page<1||page>200)throw new Error('A real server key and bounded page are required');
 if(provider==='jooble'){
  if(!/^[A-Za-z0-9_-]{8,200}$/.test(secret.key))throw new Error('Invalid key shape');const host={DE:'de.jooble.org',GB:'uk.jooble.org',FI:'fi.jooble.org'}[p.country];
  return{url:`https://${host}/api/${secret.key}`,init:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keywords:'',location:p.name,page:String(page)})},secret_in_url:true,country:p.country};
 }
 if(provider==='reed'){
  if(p.country!=='GB')throw new Error('Reed adapter is UK-only');const url=new URL('https://www.reed.co.uk/api/1.0/search');url.searchParams.set('locationName',p.name);url.searchParams.set('distanceFromLocation','18');url.searchParams.set('resultsToTake','50');url.searchParams.set('resultsToSkip',String((page-1)*50));
  return{url:url.href,init:{method:'GET',headers:{Authorization:'Basic '+Buffer.from(secret.key+':').toString('base64')}},secret_in_url:false,country:p.country};
 }
 if(!secret.appId)throw new Error('Verified Adzuna country support and app ID are required');const url=new URL(`https://api.adzuna.com/v1/api/jobs/${p.country.toLowerCase()}/search/${page}`);url.searchParams.set('app_id',secret.appId);url.searchParams.set('app_key',secret.key);url.searchParams.set('where',p.name);url.searchParams.set('distance','30');url.searchParams.set('results_per_page','50');
 return{url:url.href,init:{method:'GET',headers:{Accept:'application/json'}},secret_in_url:true,country:p.country};
}
