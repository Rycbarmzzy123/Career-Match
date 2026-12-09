"use client";
import {useEffect,useState} from 'react';
import {translator} from "@/lib/translate";
import Link from 'next/link';
type Page={directory_count:number;known_not_counted:number;generated_at:string;total:number;offset:number;next_offset:number|null;companies:{id:string;name:string;website:string;careers_url:string;aliases:string[];grade:string;access_state:string|null;counts_toward_target:boolean}[]};
export function CompanyDirectory({locale}:{locale:string}){
 const zh=locale==='zh',t=translator(locale);
 const [q,setQ]=useState(''),[grade,setGrade]=useState(''),[offset,setOffset]=useState(0),[page,setPage]=useState<Page|null>(null),[error,setError]=useState('');
 useEffect(()=>{const controller=new AbortController(),timer=setTimeout(()=>{
  const params=new URLSearchParams({q,grade,offset:String(offset),limit:'50'});
  fetch('/api/companies?'+params,{cache:'no-store',signal:controller.signal}).then(async r=>{if(!r.ok)throw new Error('unavailable');setPage(await r.json());setError('');}).catch(e=>{if(e.name!=='AbortError')setError(t('The company directory is unavailable. Please retry.','公司目录暂时无法读取，请重试。'));});
 },200);return()=>{clearTimeout(timer);controller.abort();};},[q,grade,offset,locale]);
 return <div className="page-stack"><header className="page-header"><h1>{t('Companies','公司目录')}</h1>
 <p>{page?t(`${page.directory_count} employers hiring in Germany, with their careers pages.`,`${page.directory_count} 家在德国招聘的雇主及其招聘页面。`):t('Loading directory…','正在读取目录…')}</p>
 <p className="helper">{t('A directory of careers pages — not a list of current openings.','招聘页面目录，并非当前空缺列表。')} 
 <Link className="text-link" href={`/${locale}/heatmap`}>{t('See jobs on the map','在地图上查看职位')}</Link></p></header>
 <section className="panel flex flex-col gap-4"><div className="grid gap-4 md:grid-cols-3"><label className="field md:col-span-2">{t('Search','搜索')}<input type="search" value={q} maxLength={100} onChange={e=>{setQ(e.target.value);setOffset(0);}} placeholder="Porsche · John Deere · Tesla"/></label>
 <label className="field">{t('Verification','核实程度')}<select value={grade} onChange={e=>{setGrade(e.target.value);setOffset(0);}}><option value="">{t('All','全部')}</option><option value="live_checked">{t('Page/context checked','页面及招聘语境核查')}</option><option value="source_listed">{t('Dated source-listed','带日期的来源列入')}</option><option value="access_restricted">{t('Known / access restricted','已知公司／访问受限')}</option></select></label></div>
 {error&&<p role="alert" className="error">{error}</p>}{page&&<><p aria-live="polite" className="helper">{t(`${page.total} results`,`${page.total} 条结果`)}</p><div className="source-table-wrap"><table className="source-table"><thead><tr><th>{t('Company','公司名称')}</th><th>{t('Official website','官网')}</th><th>{t('Careers','招聘页链接')}</th></tr></thead><tbody>{page.companies.map(r=><tr key={r.id}><th scope="row">{r.name}<p className="helper">{!r.counts_toward_target?t('Known only · Germany hiring unconfirmed','仅为已知入口 · 德国招聘待核实'):r.grade==='source_listed'?t('Dated source-listed','带日期的来源列入'):t('Page/context checked','页面及语境核查')}{r.access_state&&t(' · acquisition restricted',' · 采集受限')}</p>{r.aliases.length>0&&<p className="helper">{r.aliases.join(' · ')}</p>}</th><td><a href={r.website} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{r.website}</a></td><td><a href={r.careers_url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{r.careers_url}</a>{r.name.includes('Tesla')&&<p className="helper">{t('Historical US-scoped link; Germany jobs unverified.','历史美国范围链接，德国职位未核实。')}</p>}</td></tr>)}</tbody></table></div>
 <div className="pager"><button className="secondary compact" disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-50))}>{t('Previous','上一页')}</button><button className="secondary compact" disabled={page.next_offset===null} onClick={()=>setOffset(page.next_offset!)}>{t('Next','下一页')}</button></div></>}</section></div>;
}
