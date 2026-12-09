"use client";

import { useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {SourceCredit} from './source-credit';
import type { JobFeed } from "@/lib/job-feed";
import { intensityBand, type CityJob } from "@/lib/city-density";
import { selectedGeographicJobs } from "@/lib/geographic-cities";

import {MARKET_COUNTRIES,marketGeography} from "@/lib/market-geography";

const GeographicMap=dynamic(()=>import("./geographic-map-loader"),{ssr:false,loading:()=> <p className="helper" role="status">Loading local map… / 正在加载本地地图…</p>});

export function CityJobRows({jobs,locale}:{jobs:readonly CityJob[];locale:string}) {
  const t=(en:string,zh:string)=>locale==="zh"?zh:en;
  return <ul className="city-job-list">{jobs.map(job=><li key={job.job_id}><div><h3>{job.title}</h3><p className="job-meta">{job.company} · {job.location??t("Location missing", "地点缺失")}</p><SourceCredit job={job} locale={locale}/></div><a className="secondary compact" href={job.source_url} target="_blank" rel="noopener noreferrer">{job.source_credit_url?t('View & apply via source ↗','查看并前往来源申请 ↗'):t("Official job page ↗", "官方职位页 ↗")}<span className="sr-only">{t(" (opens a new tab)", "（在新标签页打开）")}</span></a></li>)}</ul>;
}

export function CityHeatmap({feed,loading,error,locale}:{feed:JobFeed|null;loading:boolean;error:string;locale:string}) {
  const t=(en:string,zh:string)=>locale==="zh"?zh:en;
  const [selection,setSelection]=useState<string|null>(null),[search,setSearch]=useState(""),[visible,setVisible]=useState(10);
  const [country,setCountry]=useState("all"),[resetToken,setResetToken]=useState(0),[uncertainVisible,setUncertainVisible]=useState(10);
  const resultHeading=useRef<HTMLHeadingElement>(null);
  const market=useMemo(()=>feed?marketGeography(feed,country):null,[feed,country]);
  const density=market?.density,geography=market?.geography;
  const header=<header className="page-header"><p className="eyebrow">{t("Explore connected sources", "探索已接入来源")}</p><h1>{t("Where are the jobs?", "职位集中在哪些城市？")}</h1><p>{t("City intensity · current public posts from connected boards", "城市强度 · 已接入招聘板的当前公开发布记录")}</p></header>;
  if (loading||(!feed&&!error)) return <div className="page-stack">{header}<section className="panel empty-state" role="status"><h2>{t("Checking public job sources…", "正在核查公开职位来源…")}</h2><p>{t("City counts will appear after the source check.", "来源核查完成后显示城市计数。")}</p></section></div>;
  if (!feed||!market||!density||!geography||feed.status==="unavailable") return <div className="page-stack">{header}<section className="panel empty-state" role="alert"><h2>{t("City counts are unavailable", "城市计数暂不可用")}</h2><p>{t("The sources could not be validated. Use Refresh jobs above. This is not a successful zero-job result.", "来源未能通过核查，请使用上方“刷新职位”。这并非成功查询到零条职位。")}</p>{error&&<p>{error}</p>}</section></div>;
  const {totals}=density;
  const bucketLabels={multi:t("Multiple / alternative locations", "多地／可选地点"),remote:t("Remote", "远程"),unknown:t("Location needs review", "地点待核对")};
  const selectedCity=density.cities.find(city=>`city:${city.name}`===selection);
  const selectedMappedCity=geography.cities.find(city=>`mapped:${city.reference.id}`===selection);
  const selectedBucket=selection==="multi"||selection==="remote"||selection==="unknown"?selection:null;
  const jobs=(selection==="unmapped"?market.unmapped:selectedGeographicJobs(geography,selection))??selectedCity?.jobs??(selectedBucket?density.buckets[selectedBucket]:[]);
  const selectedLabel=selectedMappedCity?`${selectedMappedCity.reference.city} (${selectedMappedCity.reference.country}) · ${t("mapped subset", "已映射子集")}`:selection==="unmapped"?t("Eligible posts without supported city coordinates", "有国家依据但无城市坐标的记录"):selection?.startsWith("mapped:")?t("Previously selected mapped city is no longer current", "此前选择的已映射城市已无当前记录"):selectedCity?.name??(selectedBucket?bucketLabels[selectedBucket]:null);
  const select=(value:string)=>{setSelection(value);setVisible(10);requestAnimationFrame(()=>resultHeading.current?.focus());};
  const changeCountry=(value:string)=>{setCountry(value);setSelection(null);setVisible(10);setSearch("");setResetToken(n=>n+1);};
  const cityGroups=density.cities.filter(city=>city.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  return <div className="page-stack">{header}
    <section className="panel market-filter" aria-label={t("Map country filter","地图国家筛选")}>
      <label className="field">{t("Country","国家")}<select value={country} onChange={event=>changeCountry(event.target.value)}><option value="all">{t("All UK + EU27","英国及欧盟27国全部")} ({market.verifiedMarketTotal})</option>{MARKET_COUNTRIES.map(item=><option value={item.code} key={item.code}>{item.country} ({market.countryCounts.get(item.code)??0})</option>)}</select></label>
      <button type="button" className="secondary compact" onClick={()=>changeCountry("all")}>{t("Reset market","重置全部市场")}</button>
      <p className="helper">{t("Map and its lists only: source-supported UK/EU locations. Country counts may overlap for multi-location posts; never add facets. This selector does not establish coverage of every country or enforce country rules in Matches.","仅筛选本地图及其列表：有来源依据的英国／欧盟地点。多地记录可出现在多个国家计数中，不能相加。存在国家选项不代表已覆盖该国，也不改变匹配页面的国家规则。")}</p>
    </section>
    <div className="comparison-summary" aria-label={t("Location coverage", "地点覆盖")}>
      <div><strong>{totals.current}</strong><span>{t("verified in-scope unique posts", "条本次筛选的范围内唯一记录")}</span></div>
      <div><strong>{totals.city}</strong><span>{t("in reviewed city groups", "条归入城市")}</span></div>
      <div><strong>{density.cities.length}</strong><span>{t("city labels", "个城市标签")}</span></div>
    </div>
    <p className="helper">{t("Connected boards only · one post counts once · current public posts, not unique vacancies or hiring probability. No CV is needed for this view.", "仅覆盖已接入招聘板 · 每条发布只计一次 · 统计公开发布记录，不代表独立空缺或录用概率。此视图无需简历。")}</p>
    {feed.status==="partial"&&<p role="alert" className="error">{t("Source coverage is incomplete. Only validated current records are counted; the source details above identify failures.", "来源覆盖不完整。仅统计已核查的当前记录，失败来源见上方详情。")}</p>}
    <section className="panel heat-panel geo-map-panel" aria-labelledby="geographic-map-heading">
      <div><h2 id="geographic-map-heading">{t("Map supported city locations", "有地点依据的城市地图")}</h2><p className="helper" role="status">{geography.mappedCount} / {totals.city} {t("city-group posts mapped", "条城市组记录已映射")} · {geography.mappedCount} / {totals.current} {t("all current posts", "条全部当前记录")} · {geography.cities.length} {t("supported city points", "个有依据的城市点位")}</p></div>
      <p className="helper">{t("Only exact country-qualified post locations are mapped. A confirmed example never places an entire city-label group. Bare city names and new/ambiguous matches stay in the unmapped list.", "仅映射地点中明确给出国家且已核对的记录，不以一个已确认样本替整组推定位置。仅有城市名及新增／有歧义的匹配保留为未映射。")}</p>
      <a className="text-link" href="#mapped-city-list">{t("Skip map points and use the city list", "跳过地图点位，使用城市列表")}</a>
      <GeographicMap cities={geography.cities} selected={selection} onSelect={select} locale={locale} viewKey={`${country}:${resetToken}`}/>
      <div id="mapped-city-list" className="mapped-city-controls" tabIndex={-1} role="group" aria-label={t("Mapped cities: keyboard and narrow-screen alternative", "已映射城市：键盘及窄屏替代列表")}>{geography.cities.map(city=><button type="button" className="secondary compact" key={city.reference.id} aria-pressed={selection===`mapped:${city.reference.id}`} onClick={()=>select(`mapped:${city.reference.id}`)}>{city.reference.city} ({city.reference.country}) <strong>{city.count}</strong></button>)}</div>
      <button type="button" className="secondary bucket-button" aria-pressed={selection==="unmapped"} onClick={()=>select("unmapped")}><span>{t("Eligible posts without supported city coordinates", "有国家依据但无城市坐标的记录")}</span><strong>{market.unmapped.length}</strong></button>
      <p className="helper">{t("Mapped + eligible unmapped posts = selected eligible total. Country-only, multi-location and eligible remote posts remain in lists without fabricated coordinates. Unknown locations are separate from verified totals.", "已映射＋有国家依据但无坐标的记录＝本次筛选的唯一记录数。仅国家、多地及明确合格的远程记录保留在列表，不虚构坐标。未知地点不计入已验证总数。")}</p>
    </section>
    <section className="panel heat-panel" aria-labelledby="city-grid-heading">
      <div className="source-heading"><div><h2 id="city-grid-heading">{t("City intensity grid", "城市强度网格")}</h2><p className="helper">{t("Darker tiles mean more posts. Select a city to inspect its jobs.", "颜色越深表示记录越多。选择城市查看对应职位。")}</p></div><label className="field city-search">{t("Find a city", "查找城市")}<input value={search} onChange={event=>setSearch(event.target.value)} placeholder={t("City name", "城市名称")}/></label></div>
      <ul className="heat-legend" aria-label={t("Posts per city legend", "每城市记录数图例")}>{["1–4","5–14","15–39","40+"].map((label,index)=><li key={label}><span className={`heat-swatch heat-${index}`} aria-hidden="true"/>{label} {t("posts", "条")}</li>)}</ul>
      <div className="city-grid" role="group" aria-label={t("Select a city", "选择城市")}>{cityGroups.map(city=><button type="button" key={city.name} className={`city-tile heat-${intensityBand(city.count)}`} aria-pressed={selection===`city:${city.name}`} onClick={()=>select(`city:${city.name}`)}><span>{city.name}</span><strong>{city.count}</strong><span className="city-tile-caption">{t("public posts", "条公开记录")}</span></button>)}</div>
      {!density.cities.length&&<p className="helper">{totals.current?t("No eligible locations match the reviewed city labels. Inspect the categories below.", "当前地点未匹配已核对的城市标签，请查看下方分类。"):market.originalTotals.current?t("No verified in-scope posts in this selection. Zero is not proof of no vacancies in this country.", "本次筛选没有已验证范围内记录；零条不代表该国没有空缺职位。"):t("The connected sources successfully returned no current posts.", "已接入来源成功返回零条当前记录。")}</p>}
      {!!density.cities.length&&!cityGroups.length&&<p role="status" className="helper">{t("No city matches this search. Clear the search to see all cities.", "没有匹配的城市，请清空搜索查看全部城市。")}</p>}
    </section>
    <section className="panel heat-panel" aria-labelledby="other-locations-heading"><h2 id="other-locations-heading">{t("Locations kept outside city counts", "未计入城市的地点")}</h2><div className="location-buckets">{(["multi","remote","unknown"] as const).map(kind=><button type="button" className="secondary bucket-button" key={kind} aria-pressed={selection===kind} onClick={()=>select(kind)}><span>{bucketLabels[kind]}</span><strong>{totals[kind]}</strong></button>)}</div><p className="helper">{t("Multiple cities and city-or-remote options stay in one separate group. Remote regions are not assigned to a city. Country-only, missing and unreviewed labels need review.", "多城市及城市／远程选项单独归组。远程地区不分配到城市；仅国家、缺失及尚未核对的标签归为地点待核对。")}</p></section>
    <section className="panel heat-panel" aria-labelledby="selected-location-heading"><div className="source-heading"><h2 id="selected-location-heading" ref={resultHeading} tabIndex={-1}>{selectedLabel??t("Select a location above", "请在上方选择地点")}</h2><p role="status" aria-live="polite" className="helper">{selectedLabel?`${jobs.length} ${t("posts", "条记录")}`:t("City and category selections show their source records here.", "选择城市或分类后，此处显示对应来源记录。")}</p></div>
      {selectedLabel&&!jobs.length&&<p className="helper">{t("No current posts in this group.", "此分类暂无当前记录。")}</p>}
      {selectedMappedCity&&<p className="helper">{t("Approximate city reference:", "近似城市参考点：")} <a className="text-link" href={selectedMappedCity.reference.source_url} target="_blank" rel="noopener noreferrer">GeoNames {selectedMappedCity.reference.id}</a> · {t("Country", "国家代码")} {selectedMappedCity.reference.country}. {t("Only supported post identities appear below; the original grid may include additional unmapped posts.", "下方仅显示有地点依据的记录，原有网格可能包含其他未映射记录。")}</p>}
      <CityJobRows jobs={jobs.slice(0,visible)} locale={locale}/>
      {jobs.length>visible&&<button type="button" className="secondary" onClick={()=>setVisible(value=>value+10)}>{t("Show 10 more", "再显示10条")}</button>}
    </section>
    <details className="comparison-details"><summary>{t("Outside verified totals: location needs review","不计入已验证总数：地点待核查")} ({market.uncertain.length})</summary><p className="helper">{t("These records are not assigned to the selected country. Bare ambiguous cities, Europe/EMEA/worldwide remote wording and missing locations need evidence. Known out-of-scope records are excluded from this map and its results:","这些记录未被分配到所选国家。仅有歧义城市名、Europe／EMEA／worldwide远程及缺失地点需要依据。已知范围外记录不进入地图和地图结果：")} {market.outOfScope.length}</p><CityJobRows jobs={market.uncertain.slice(0,uncertainVisible)} locale={locale}/>{market.uncertain.length>uncertainVisible&&<button className="secondary" type="button" onClick={()=>setUncertainVisible(n=>n+10)}>{t("Show 10 more","再显示10条")}</button>}</details>
    <details className="comparison-details"><summary>{t("Counting rules & freshness", "计数规则与时效")}</summary><p className="helper mt-3">{t("Exact reviewed source labels are grouped using a small local alias list. Bare city names retain source uncertainty; no country or work eligibility is inferred. The geographic map adds verified reference points only for supported individual post locations; it uses no external geocoding. Unrecognised new spellings stay outside city counts. Hybrid posts count in a city only when that label is recognised. Repeated copies of one city in a post count once.", "使用本地有限别名表对已核对的来源标签分组。仅有城市名时保留不确定性，不推断国家或工作资格。地理地图仅为具有依据的单条记录增加已核对参考点，不使用外部地理编码。新出现且未识别的写法不计入城市；混合办公仅在城市标签可识别时归入城市，一条发布重复写同一城市只计一次。")}</p><p className="evidence">{t("Source check:", "来源核查：")} {feed.checked_at}<br/>{t("Pool:", "职位池：")} {feed.snapshot_id}<br/>{t("Coordinate registry:", "坐标登记表：")} {geography.registryVersion}<br/>{t("Stale excluded:", "已排除过期记录：")} {market.originalTotals.staleExcluded} · {t("Unvalidated-source records excluded:", "已排除未核查来源记录：")} {market.originalTotals.sourceExcluded} · {t("Duplicate IDs excluded:", "已排除重复ID：")} {market.originalTotals.duplicates}</p><p className="helper mt-3">{t("Refresh jobs above rechecks sources. Checks run on request, not continuously. Publication dates and historical trends are not available in this metric. Qualification checks apply separately in Matches.", "上方“刷新职位”会重新核查来源，按请求检查而非持续推送。此指标不提供发布日期或历史趋势；资格核对请查看匹配职位。")}</p></details>
  </div>;
}
