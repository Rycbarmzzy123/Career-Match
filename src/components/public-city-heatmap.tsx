"use client";
import type {ConsumerSummary as PublicSummary} from "@/lib/consumer-jobs";
import {translator} from "@/lib/translate";
import {MetroJobMapLoader} from "./metro-job-map-loader";
import {PilotSupply} from './pilot-supply';

export function PublicCityHeatmap({feed,loading,error,locale}:{feed:PublicSummary|null;loading:boolean;error:string;locale:string}){
 const t=translator(locale);
 const header=<header className="page-header"><h1>{t('Job map','职位地图')}</h1><p>{t('Explore jobs around Mannheim, Manchester and London, town by town.','按城镇浏览曼海姆、曼彻斯特与伦敦周边的职位。')}</p></header>;
 if(!feed)return <div className="page-stack">{header}<section className="panel empty-state" role={error?'alert':'status'}><h2>{error?t('Jobs are unavailable right now','职位暂时不可用'):t('Loading jobs…','正在读取职位…')}</h2><p>{error||t('This takes a moment.','请稍候。')}</p></section></div>;
 return <div className="page-stack">{header}<PilotSupply feed={feed} locale={locale}/><MetroJobMapLoader feed={feed} locale={locale}/></div>;
}
