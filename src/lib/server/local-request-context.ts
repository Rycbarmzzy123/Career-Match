/** Consistency check only: headers never establish a serving purpose or grant. */
export function localRequestContext(request:Request){
 const url=new URL(request.url),urlAuthority=url.host.toLowerCase();
 const allowed=['127.0.0.1:3003','[::1]:3003','localhost:3003'];
 if(url.protocol!=='http:'||!allowed.includes(urlAuthority))return false;
 const single=(value:string|null)=>value!==null&&value.length>0&&value.length<=256&&!value.includes(',')&&value===value.trim();
 const address=(value:string)=>value==='127.0.0.1'||value==='::ffff:127.0.0.1'?'ipv4':value==='::1'||value==='[::1]'?'ipv6':null;
 const h=request.headers;
 // NextRequest normalizes 127.0.0.1/[::1] in .url to localhost. Retain
 // the exact original Host for forwarding/origin consistency; never normalize
 // arbitrary 127/8 addresses or external hosts into the permitted authority.
 const originalHost=h.get('host'),authority=(originalHost??urlAuthority).toLowerCase();
 if(!allowed.includes(authority)||originalHost!==null&&!single(originalHost)||urlAuthority==='localhost:3003'&&originalHost===null)return false;
 if(urlAuthority!==authority&&urlAuthority!=='localhost:3003')return false;
 for(const name of ['host','x-forwarded-host']){const value=h.get(name);if(value!==null&&(!single(value)||value.toLowerCase()!==authority))return false;}
 const origin=h.get('origin');if(origin!==null&&origin.toLowerCase()!==`http://${authority}`)return false;
 const port=h.get('x-forwarded-port'),proto=h.get('x-forwarded-proto'),client=h.get('x-forwarded-for');
 if(port!==null&&port!=='3003'||proto!==null&&proto!=='http'||client!==null&&(!single(client)||!address(client)))return false;
 const forwarded=h.get('forwarded');
 if(forwarded!==null){
  if(!single(forwarded))return false;
  const seen=new Set<string>();
  for(const entry of forwarded.split(';')){
   const match=/^\s*(for|host|proto)=(?:"([^"\\]+)"|([^\s"=]+))\s*$/i.exec(entry);
   if(!match||seen.has(match[1].toLowerCase()))return false;
   const name=match[1].toLowerCase(),value=match[2]??match[3];seen.add(name);
   if(name==='host'&&value.toLowerCase()!==authority||name==='proto'&&value!=='http'||name==='for'&&(!address(value)||client!==null&&address(value)!==address(client)))return false;
  }
 }
 return true;
}
