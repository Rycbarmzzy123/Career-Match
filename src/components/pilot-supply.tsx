'use client';
import {useEffect,useState} from 'react';
import {translator} from "@/lib/translate";
import {fetchPublic} from '@/lib/public-client';
import type {ConsumerSummary} from '@/lib/consumer-jobs';
import type {PilotId} from '@/lib/pilot-cities';
type Supply={snapshot_id:string;cities:{id:PilotId;name:string;country:string;city_inventory:number;nearby_inventory:number;city:number;nearby_30km:number;unknown_mode:number}[];source_coverage:string};
/** Per-city counts for the two pilot cities. The job list itself lives in the map below. */
export function PilotSupply({feed,locale}:{feed:ConsumerSummary;locale:string}){
 const t=translator(locale);
 const [s,setS]=useState<Supply|null>(null),[error,setError]=useState('');
 useEffect(()=>{const c=new AbortController();fetchPublic<Supply>({view:'pilot'},c.signal).then(v=>{setS(v);setError('');}).catch(()=>{if(!c.signal.aborted)setError(t('City counts are unavailable right now.','城市计数暂时不可用。'));});return()=>c.abort();},[feed.snapshot_id]);
 if(error)return <p role="alert" className="error">{error}</p>;
 if(!s)return <p className="status-line" role="status">{t('Loading city counts…','正在读取城市计数…')}</p>;
 return <div className="city-summary">{s.cities.map(c=><div className="city-card" key={c.id}>
  <span className="helper">{c.name} · {c.country}</span>
  <strong>{c.city_inventory.toLocaleString()}</strong>
  <span>{t('jobs in the city','个市内职位')}</span>
  <span className="helper">{t(`+ ${c.nearby_inventory} within 30 km · ${c.city} confirmed on-site`,`另有 30 公里内 ${c.nearby_inventory} 个 · 其中 ${c.city} 个确认现场办公`)}</span>
 </div>)}</div>;
}
