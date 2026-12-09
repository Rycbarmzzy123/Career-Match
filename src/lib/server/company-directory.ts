/** Existing evidence-backed directory; local queries never crawl company sites. */
import {readFileSync,statSync} from "node:fs";
import {resolve} from "node:path";
type Row={id:string;公司名称:string;官网:string;招聘页链接:string;aliases?:string[];verification_status:string;access_state?:string};
let cached:{stamp:string;rows:Row[];count:number;known:number;generated_at:string}|undefined;
const fold=(s:string)=>s.normalize('NFKC').toLocaleLowerCase();
export function companyDirectory(q='',offset=0,limit=50,grade=''){
 const path=resolve('../docs/data/Database_Company 10.26/Database_Company 10.26.json'),s=statSync(path),stamp=`${s.mtimeMs}:${s.size}`;
 if(cached?.stamp!==stamp){const data=JSON.parse(readFileSync(path,'utf8'));cached={stamp,rows:[...data.companies,...(data.known_employers??[])],count:data.companies.length,known:data.known_employers?.length??0,generated_at:data.metadata.generated_at};}
 const word=fold(q.trim()),rows=cached.rows.filter(r=>(!grade||r.verification_status===grade)&&(!word||fold([r.公司名称,r.官网,r.招聘页链接,...r.aliases??[]].join(' ')).includes(word)));
 return{directory_count:cached.count,known_not_counted:cached.known,generated_at:cached.generated_at,total:rows.length,offset,limit,next_offset:offset+limit<rows.length?offset+limit:null,companies:rows.slice(offset,offset+limit).map(r=>({id:r.id,name:r.公司名称,website:r.官网,careers_url:r.招聘页链接,aliases:r.aliases??[],grade:r.verification_status,access_state:r.access_state??null,counts_toward_target:r.verification_status!=='access_restricted'}))};
}
