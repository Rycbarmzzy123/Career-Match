"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type ChangeEvent, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { extractProfile, normalizeProfile, SYNTHETIC_CV, type Profile, type Match } from "@/lib/baseline";
import { readCVFile, singleCVFile } from "@/lib/cv-file";
import { LanguagePreference, ProfileQualifications } from "./profile-editor";
import {CONSUMER_FEED_VERSION,type ConsumerSummary as PublicSummary} from "@/lib/consumer-jobs";
import {ATS_LABELS,INDEX_METHOD} from "@/lib/public-jobs";
import {comparePublicSnapshot,type AiRunStatus} from "@/lib/public-client";
import {profileAiQueries,warmUpAi} from "@/lib/ai-client";
import { PublicCityHeatmap } from "./public-city-heatmap";
import { TrackerControl } from "./applications-tracker";
import { useApplications } from "@/lib/applications";
import {SourceCredit} from './source-credit';
import {PublicPrivacy} from './public-privacy';
import {BAND_LABELS,jobLevel,type FitBand,type JobFacts} from "@/lib/match-score";
import {targetCountries} from "@/lib/target-countries";
import {translator,pickPair,numberLocale} from "@/lib/translate";
import {profileFile,profileFromFile,ProfileFileError,MAX_PROFILE_FILE_BYTES} from "@/lib/profile-file";
import {groupMatches,type OtherPosting} from "@/lib/match-groups";
const LOCAL_LICENSED=process.env.NEXT_PUBLIC_CAREERMATCH_LOCAL_LICENSED==='1';
const PUBLIC_BETA=process.env.NEXT_PUBLIC_CAREERMATCH_PUBLIC_BETA==='1'||LOCAL_LICENSED;

type Run = { run_id: string; method: string; profile_version: string; snapshot_id: string; elapsed_ms: number; matches: Match[]; feed: PublicSummary; processed:number; total:number; retained:number; ai?: AiRunStatus };
type Session = { locale: string; raw: string; setRaw: (s: string) => void; profile: Profile | null; setProfile: (p: Profile | null) => void; run: Run | null; setRun: (r: Run | null) => void; clear: () => void; epoch: number; notice: string; setNotice: (s: string) => void;
  feed: PublicSummary|null; feedLoading: boolean; feedError: string; loadFeed: (force?:boolean)=>Promise<PublicSummary>; compare:(profile:Profile,feed:PublicSummary,start:number)=>Promise<Run>; matchProgress:{done:number;total:number}|null; cancelComparison:()=>void };
const Context = createContext<Session | null>(null);
const copy = translator;
/** Server/client messages that mean "the job list changed while comparing". */
const SNAPSHOT_CHANGED = /snapshot changed|pool\/version changed/i;
function Timestamp({ value, locale }: { value: string; locale: string }) {
  return <time dateTime={value} title={value}>{new Date(value).toLocaleString(numberLocale(locale), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>;
}
function Steps({ current, locale }: { current: number; locale: string }) {
  const t = copy(locale);
  return <ol className="steps" aria-label={t("Your progress", "当前进度")}>
    {[t("Add CV", "添加简历"), t("Review profile", "核对资料"), t("See matches", "查看匹配")].map((label, i) => <li key={label} className={i + 1 === current ? "current" : i + 1 < current ? "complete" : ""} aria-current={i + 1 === current ? "step" : undefined}><span aria-hidden="true">{i + 1 < current ? "✓" : i + 1}</span>{label}</li>)}
  </ol>;
}
export function CandidateSession({ children, locale }: { children: ReactNode; locale: string }) {
  const t = copy(locale);
  const [raw, setRaw] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [epoch, setEpoch] = useState(0), [notice, setNotice] = useState("");
  const [feed,setFeed]=useState<PublicSummary|null>(null),[feedLoading,setFeedLoading]=useState(false),[feedError,setFeedError]=useState("");
  const pendingFeed=useRef<Promise<PublicSummary>|null>(null);
  const matchAbort=useRef<AbortController|null>(null),[matchProgress,setMatchProgress]=useState<{done:number;total:number}|null>(null);
  function cancelComparison(){matchAbort.current?.abort();setMatchProgress(null);}
  // Read the saved job index once on arrival; it never contains CV data.
  useEffect(()=>{if(!feed)void loadFeed().catch(()=>{});},[]);
  // When the source summary ages out, re-read it in the background. Existing results stay visible;
  // the matches page offers "compare again" once the job pool has changed.
  useEffect(()=>{if(!feed)return;const timer=setTimeout(()=>{void loadFeed().catch(()=>{});},Math.max(1000,Math.min(900000,Date.parse(feed.expires_at)-Date.now()+500)));return()=>clearTimeout(timer);},[feed?.snapshot_id,feed?.expires_at]);
  // A failed background read (e.g. the worker is restarting) retries on its own.
  useEffect(()=>{if(feed||!feedError)return;const timer=setTimeout(()=>{void loadFeed().catch(()=>{});},30000);return()=>clearTimeout(timer);},[feed,feedError]);
  async function compare(profile:Profile,feed:PublicSummary,start:number):Promise<Run>{
    cancelComparison();const controller=new AbortController();matchAbort.current=controller;setMatchProgress({done:0,total:feed.total});
    // Embedding starts now and runs while the job pool downloads; a failure is reported by the run, never thrown here.
    const ai=profileAiQueries(profile);ai.catch(()=>{});
    try{const result=await comparePublicSnapshot(profile,feed,{signal:controller.signal,progress:(done,total)=>setMatchProgress({done,total}),ai});controller.signal.throwIfAborted();return{run_id:crypto.randomUUID(),method:INDEX_METHOD,profile_version:profile.profile_version,snapshot_id:feed.snapshot_id,elapsed_ms:Math.round(performance.now()-start),feed,...result};}
    finally{if(matchAbort.current===controller){matchAbort.current=null;setMatchProgress(null);}}
  }
  function loadFeed(_force=false):Promise<PublicSummary>{
    if(pendingFeed.current)return pendingFeed.current;
    setFeedLoading(true);setFeedError("");
    pendingFeed.current=(async()=>{
      for(let attempt=0;attempt<2;attempt++){
        const res=await fetch("/api/jobs?view=summary",{cache:"no-store",signal:AbortSignal.timeout(15000)}),data=await res.json();
        if(res.status===503&&!attempt){await new Promise(r=>setTimeout(r,500));continue;}
        if(!res.ok){if(res.status===403){cancelComparison();setRun(null);}
        throw new Error(data.code==="SOURCE_REFRESH_REQUIRED"?t("The saved job list needs a source update. Your CV and profile are still in this tab.","职位列表需要更新来源数据。简历和资料仍保留在当前标签页。"):data.error??"Job data unavailable");}
        if(data.feed_version!==CONSUMER_FEED_VERSION||!Array.isArray(data.boards)||!Number.isSafeInteger(data.total))throw new Error("Invalid public metadata summary");
        if(feed&&feed.access_revision!==data.access_revision){cancelComparison();setRun(null);}
        setFeed(data);return data as PublicSummary;
      }
      throw new Error("Public index is loading");
    })().catch(error=>{setFeed(null);setFeedError(error instanceof Error?error.message:"Job data unavailable; your CV and profile stay in this tab");throw error;}).finally(()=>{pendingFeed.current=null;setFeedLoading(false);});
    return pendingFeed.current;
  }
  function clear() { cancelComparison(); setRaw(""); setProfile(null); setRun(null); setEpoch(n => n+1); setNotice(t("Session cleared. Your CV, profile and matches were removed from this tab.", "会话已清除，当前简历、资料和匹配结果已从此标签页移除。")); }
  return <Context.Provider value={{ locale, raw, setRaw, profile, setProfile, run, setRun, clear, epoch, notice, setNotice,feed,feedLoading,feedError,loadFeed,compare,matchProgress,cancelComparison }}>
    {notice && <p role="status" className="notice mb-5">{notice}</p>}
    <div key={epoch}>{children}</div>
  </Context.Provider>;
}
function useSession() { const session = useContext(Context); if (!session) throw new Error("Missing candidate session"); return session; }

export function CandidateHeatmap() {
  const session=useSession();
  return <PublicCityHeatmap feed={session.feed} loading={session.feedLoading} error={session.feedError} locale={session.locale}/>;
}

/** One quiet line: how many jobs, from how many sources, how fresh. Details live on Sources & method. */
function SourceStatusLine(){
  const s=useSession(),t=copy(s.locale),feed=s.feed;
  if(s.feedError)return <p role="alert" className="error">{s.feedError}</p>;
  if(!feed)return <p className="status-line" role="status">{t("Loading jobs…","正在读取职位…")}</p>;
  const live=feed.boards.filter(b=>b.status==="current").length;
  return <p className="status-line" role="status"><span><strong>{feed.total.toLocaleString(numberLocale(s.locale))}</strong> {t("jobs in the UK & EU","个英国及欧盟职位")}</span><span>{live}/{feed.registered_boards} {t("sources live","个来源可用")}</span><span>{t("Updated","更新于")} <Timestamp value={feed.checked_at} locale={s.locale}/></span><Link className="text-link" href={`/${s.locale}/methodology`}>{t("Sources","来源")}</Link></p>;
}

/** Full source table for the Sources & method page. */
export function SourcesPanel(){
  const s=useSession(),t=copy(s.locale),feed=s.feed;
  async function reload(){s.cancelComparison();s.setRun(null);try{await s.loadFeed(true);}catch{}}
  return <section className="panel" aria-labelledby="sources-heading" aria-busy={s.feedLoading}>
    <div className="page-title-row"><div><h2 id="sources-heading">{t("Job sources","职位来源")}</h2><p className="helper">{t("A sample of connected sources, not the whole job market. Each job links to its original posting.","已接入来源的样本，并非整个就业市场；每个职位都链接到原始发布页。")}</p></div><button className="secondary compact" disabled={s.feedLoading} onClick={reload}>{s.feedLoading?t("Checking…","正在检查…"):t("Check again","重新检查")}</button></div>
    {s.feedError&&<p role="alert" className="error mt-3">{s.feedError}</p>}
    {feed&&<div className="mt-4 flex flex-col gap-3"><SourceStatusLine/>
      {feed.status!=="complete"&&<p className="helper">{t("Some sources are temporarily unavailable; only available, unexpired jobs are compared.","部分来源暂时不可用，只比较可用且未过期的职位。")}</p>}
      <p className="helper">{feed.employers} {t("employers","家雇主")} · {feed.unknown} {t("country unknown (not compared)","条国家未知（不参与比较）")} · {feed.outside} {t("outside UK/EU","条位于英国／欧盟以外")} · {feed.stale} {t("expired","条已过期")}</p>
      <div className="source-table-wrap" tabIndex={0}><table className="source-table"><thead><tr><th>{t("Source","来源")}</th><th>{t("Status","状态")}</th><th>{t("Jobs","职位")}</th><th>{t("Last checked","最近检查")}</th></tr></thead><tbody>{feed.boards.map(b=><tr key={b.source_id}><th><a href={b.official_url??undefined} target="_blank" rel="noopener noreferrer">{b.company}</a> · {ATS_LABELS[b.provider]}</th><td>{b.status==="current"?t("Available","可用"):b.status==="pending"?t("Waiting","等待检查"):t("Unavailable","不可用")}</td><td>{b.eligible_posts}</td><td>{b.checked_at?<Timestamp value={b.checked_at} locale={s.locale}/>:"—"}</td></tr>)}</tbody></table></div></div>}
  </section>;
}

export function SiteFooter(){
  const s=useSession(),t=copy(s.locale);
  return <footer className="site-footer"><span>{t("Your CV stays in this browser tab · CareerMatch never applies for you","简历只保留在当前浏览器标签页 · CareerMatch 不会代你申请")}</span><nav aria-label={t("Information","信息")}><Link href={`/${s.locale}/privacy`}>{t("Privacy","隐私")}</Link><Link href={`/${s.locale}/methodology`}>{t("Sources & method","来源与方法")}</Link><button type="button" onClick={s.clear}>{t("Clear session","清除会话")}</button></nav></footer>;
}

export function CandidateUpload({ locale }: { locale: string }) {
  const s = useSession(), router = useRouter(), t = copy(locale);
  const latestLocale = useRef(locale); latestLocale.current = locale;
  const [error, setError] = useState(""), [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false), [extractionId, setExtractionId] = useState(0), [fileName, setFileName] = useState(""), [savedFingerprint, setSavedFingerprint] = useState("");
  const readId = useRef(0), parserAbort = useRef<AbortController | null>(null);
  const profileHeading = useRef<HTMLHeadingElement>(null), errorMessage = useRef<HTMLParagraphElement>(null);
  useEffect(() => () => { readId.current += 1; parserAbort.current?.abort(); s.cancelComparison(); }, []);
  useEffect(() => {
    const preventNavigation = (event: DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    window.addEventListener("dragover", preventNavigation); window.addEventListener("drop", preventNavigation);
    return () => { window.removeEventListener("dragover", preventNavigation); window.removeEventListener("drop", preventNavigation); };
  }, []);
  useEffect(() => { if (error) errorMessage.current?.focus(); }, [error]);
  const edit = (p: Profile) => { s.cancelComparison(); s.setProfile({ ...p, confirmed_by_user: false }); s.setRun(null); s.setNotice(""); };
  const invalidateInput = (text: string) => { s.cancelComparison(); s.setRaw(text); s.setProfile(null); s.setRun(null); s.setNotice(""); setError(""); };
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []); e.target.value = "";
    if (files.length) await uploadFiles(files);
  }
  async function uploadFiles(files: ArrayLike<File>) {
    if (reading) return;
    let file: File;
    try { file = singleCVFile(files); } catch (error) { setError(error instanceof Error ? error.message : "Choose one CV file."); return; }
    // A profile saved earlier with "Save profile to file" is loaded as is (no CV parsing).
    if (/\.json$/i.test(file.name)) {
      ++readId.current; parserAbort.current?.abort();
      try {
        if (file.size > MAX_PROFILE_FILE_BYTES) throw new ProfileFileError("too_large");
        const loaded = profileFromFile(await file.text());
        invalidateInput(""); s.setProfile(loaded); setExtractionId(n => n + 1); setSavedFingerprint(JSON.stringify(loaded));
        s.setNotice(t("Profile loaded from your saved file. Check it, then show your matches.", "已从保存的文件载入资料。请核对后查看匹配。"));
        requestAnimationFrame(() => profileHeading.current?.focus());
      } catch { setError(t("This file is not a saved CareerMatch profile. Choose a CV, or a careermatch-profile .json file.", "这不是 CareerMatch 保存的资料文件。请选择简历，或 careermatch-profile 开头的 .json 文件。")); }
      return;
    }
    const id = ++readId.current; parserAbort.current?.abort();
    const controller = new AbortController(); parserAbort.current = controller;
    invalidateInput(""); setReading(true);
    try { const result = await readCVFile(file, controller.signal); if (id === readId.current) { invalidateInput(result.text); s.setNotice(result.notice); } }
    catch (e) { if (id === readId.current) setError(e instanceof Error ? e.message : t("Could not read file.", "无法读取文件。")); }
    finally { if (id === readId.current) setReading(false); }
  }
  function extract(text = s.raw) {
    try {
      const p = extractProfile(text); s.setProfile(p); setExtractionId(n=>n+1); s.setRun(null); s.setNotice(""); setError("");
      requestAnimationFrame(() => profileHeading.current?.focus());
    } catch (e) { setError(e instanceof Error ? e.message : t("Could not extract profile.", "无法提取资料。")); }
  }
  async function confirm() {
    if (!s.profile) return;
    const p = normalizeProfile({ ...s.profile, confirmed_by_user: true });
    s.setProfile(p); s.setRun(null); setReading(true); setError("");
    const start = performance.now(), id = ++readId.current;
    try {
      // Only public-job requests cross the network; CV/profile stay in this tab.
      let feed = await s.loadFeed();
      if (id !== readId.current) return;
      // The background job refresh can replace the job list mid-comparison: reload it and retry (twice at most).
      let comparison: Run | null = null;
      for (let attempt = 0; !comparison; attempt++) {
        try { comparison = await s.compare(p, feed, start); }
        catch (e) { if (attempt < 2 && SNAPSHOT_CHANGED.test(e instanceof Error ? e.message : "")) { feed = await s.loadFeed(true); if (id !== readId.current) return; continue; } throw e; }
      }
      if(id!==readId.current)return; s.setRun(comparison); s.setNotice(""); router.push("/" + latestLocale.current + "/matches");
    } catch (e) {
      if (id !== readId.current) return;
      const message = e instanceof Error ? e.message : "";
      setError(SNAPSHOT_CHANGED.test(message) ? t("The job list is being updated. Please try again in a minute.", "职位列表正在更新，请一分钟后再试。") : message || t("Matching failed. Please retry.", "匹配失败，请重试。"));
    }
    finally { if (id === readId.current) setReading(false); }
  }
  const p = s.profile, progress = s.matchProgress;
  // Load the in-browser AI model while the user reviews the profile, so matching does not wait for it.
  useEffect(() => { if (p) warmUpAi(); }, [!!p]);
  // Warn before closing or reloading the tab while the profile has changes that were not saved to a file.
  const fingerprint = p ? JSON.stringify({ ...p, confirmed_by_user: false }) : "";
  const unsaved = !!p && fingerprint !== savedFingerprint;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  function saveProfile() {
    if (!p) return;
    const file = profileFile(normalizeProfile(p));
    const url = URL.createObjectURL(new Blob([file.text], { type: "application/json" })), a = document.createElement("a");
    a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSavedFingerprint(fingerprint);
  }
  const setPref = (patch: Partial<Profile["preferences"]>) => p && edit({ ...p, preferences: { ...p.preferences, ...patch } });
  return <div className="page-stack">
    <header className="page-header center"><h1>{t("Find the jobs that fit you.", "找到真正适合你的工作。")}</h1><p>{t("Add your CV. CareerMatch builds an editable profile right in your browser, then ranks every job for you — and tells you why.", "添加简历，CareerMatch 会在浏览器内生成可编辑的求职资料，为你给每个职位排序，并说明理由。")}</p><Steps current={p ? 2 : 1} locale={locale}/></header>
    <section className="panel upload-panel" aria-labelledby="upload-heading" aria-busy={reading}>
      <div className="section-heading"><h2 id="upload-heading">{t("Add your CV", "添加简历")}</h2><p className="helper">{t("Read in this browser tab. Your file is never uploaded to a server or an AI service.", "在当前浏览器标签页内读取，文件不会上传到服务器或 AI 服务。")} <Link className="text-link" href={`/${locale}/privacy`}>{t("Privacy","隐私说明")}</Link></p></div>
      <div className={"upload-zone"+(dragging?" drag-active":"")} data-testid="cv-drop-zone" onDragOver={e=>{e.preventDefault();if(!reading)setDragging(true);}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragging(false);}} onDrop={e=>{e.preventDefault();e.stopPropagation();setDragging(false);if(e.dataTransfer.files.length===1)setFileName(e.dataTransfer.files[0].name);void uploadFiles(e.dataTransfer.files);}}>
        <span className="upload-icon" aria-hidden="true">↑</span>
        <p className="upload-drop-label">{t("Drop your CV here", "把简历拖到这里")}</p>
        {/* The browser's own file button follows the browser language, so it is hidden and replaced by a localized one. */}
        <input id="cv-file" className="file-input" type="file" accept=".txt,.pdf,.docx,.json,text/plain,application/pdf,application/json,application/vnd.openxmlformats-officedocument.wordprocessingml.document" aria-describedby="cv-formats cv-file-name" disabled={reading} onChange={e => { setFileName(e.target.files?.[0]?.name ?? ""); void upload(e); }}/>
        <div className="file-pick"><label htmlFor="cv-file" className={"primary compact" + (reading ? " disabled" : "")}>{t("Choose a CV file", "选择简历文件")}</label><span id="cv-file-name" className="helper">{fileName || t("No file chosen", "未选择文件")}</span></div>
        <p id="cv-formats" className="helper">{t("PDF or DOCX up to 5 MB · TXT up to 100 KB", "PDF 或 DOCX 不超过 5 MB · TXT 不超过 100 KB")}<br/>{t("Saved your profile before? Choose or drop your careermatch-profile .json file to continue.", "之前保存过资料？选择或拖入 careermatch-profile 开头的 .json 文件即可继续。")}</p>
        <button className="text-link" disabled={reading} onClick={() => { invalidateInput(SYNTHETIC_CV); extract(SYNTHETIC_CV); }}>{t("Try with a sample CV", "用示例简历试试")}</button>
      </div>
      <details open={!!s.raw && !p}><summary>{t("Or paste CV text", "或粘贴简历文字")}</summary><textarea id="cv-text" aria-label={t("CV text", "简历文字")} className="cv-text mt-3" rows={6} value={s.raw} disabled={reading} onChange={e => invalidateInput(e.target.value)} placeholder={t("Paste the text of your CV…", "在此粘贴简历文字…")} autoComplete="off" spellCheck={false} aria-describedby={error && !p ? "cv-error cv-formats" : "cv-formats"} aria-invalid={!!error && !p}/></details>
      {error && !p && <p id="cv-error" ref={errorMessage} tabIndex={-1} role="alert" className="error">{error}</p>}
      {!p && <div className="action-row"><button className="primary" disabled={reading || !s.raw.trim()} onClick={() => extract()}>{reading ? t("Reading…", "正在读取…") : t("Continue", "继续")}</button><p className="helper">{t("Scanned PDFs and legacy .doc files are not supported.", "不支持扫描版 PDF 和旧版 .doc 文件。")}</p></div>}
    </section>
    {p && <>
      <section className="panel profile-card" aria-labelledby="profile-heading">
        <div className="section-heading"><h2 id="profile-heading" ref={profileHeading} tabIndex={-1}>{t("Your profile", "你的资料")}</h2><p className="helper">{t("Filled in from your CV. Check it and edit anything — missing details simply stay blank.", "已根据简历预填。请核对并修改，缺失的信息保持空白即可。")}</p></div>
        <ProfileQualifications key={extractionId} profile={p} onChange={edit} disabled={reading} locale={locale}/>
      </section>
      <section className="panel profile-card" aria-labelledby="goals-heading">
        <div className="section-heading"><h2 id="goals-heading">{t("What you’re looking for", "你想找什么工作")}</h2><p className="helper">{t("These rank your matches. They never hide jobs.", "这些偏好只影响排序，不会隐藏职位。")}</p></div>
        <div className="grid gap-4 md:grid-cols-3">{p.preferences.intentions.map((value,i) => <label className="field" key={i}>{i===0?t("Target role", "目标岗位"):t(`Also interested in (${i+1})`, `其他意向（${i+1}）`)}<input value={value} disabled={reading} placeholder={i === 0 ? t("e.g. finance analyst", "例如 finance analyst") : t("Optional", "选填")} onChange={e => { const intentions = [...p.preferences.intentions] as [string,string,string]; intentions[i] = e.target.value; setPref({ intentions }); }}/></label>)}</div>
        <div className="grid gap-4 md:grid-cols-3"><label className="field">{t("City", "城市")}<input list="source-locations" value={p.preferences.city} disabled={reading} placeholder={t("e.g. Mannheim", "例如 Mannheim")} onChange={e => setPref({ city: e.target.value })}/></label><label className="field">{t("Target countries", "目标国家")}<input value={p.preferences.country} disabled={reading} placeholder={t("e.g. Germany, United Kingdom", "例如 德国, 英国")} onChange={e=>setPref({ country: e.target.value })}/>{(() => { const u = targetCountries(p.preferences.country).unknown; return u.length ? <span className="helper">{t("Not recognised (not used for ranking):", "无法识别（排序时不使用）：")} {u.join(", ")}</span> : <span className="helper">{t("Jobs in other countries rank lower", "其他国家的职位排名会靠后")}</span>; })()}</label><label className="field">{t("Experience stage", "经验阶段")}<select value={p.preferences.experience_stage} disabled={reading} onChange={e => setPref({ experience_stage: e.target.value })}><option value="">{t("Any", "不限")}</option>{[["Student / internship",t("Student / internship","学生／实习")],["Entry level",t("Entry level","入门级")],["Experienced",t("Experienced","有经验")]].map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></label></div>
        <datalist id="source-locations">{s.feed?.suggestions.locations.map(l=><option value={l} key={l}/>)}</datalist>
        <LanguagePreference profile={p} onChange={edit} disabled={reading} locale={locale}/>
        {error && <p ref={errorMessage} tabIndex={-1} role="alert" className="error">{error}</p>}
        <div className="save-row"><p className="helper">{unsaved ? t("Closing this tab deletes your profile. Save it as a file on your computer and load it here next time.", "关闭此标签页会清空资料。可将资料保存为电脑上的文件，下次在这里载入即可继续。") : t("Profile saved to a file. Load it here next time to continue.", "资料已保存为文件。下次在这里载入即可继续。")}</p><button type="button" className="secondary compact" disabled={reading} onClick={saveProfile}>{t("Save profile to file", "将资料保存为文件")}</button></div>
        <div className="confirm-row"><div><strong>{t("Looks right?", "确认无误？")}</strong><p className="helper">{s.feed?t(`Compare with ${s.feed.total.toLocaleString(numberLocale(locale))} jobs using rules and an AI language model — both run entirely in this tab.`,`将用规则和 AI 语言模型与 ${s.feed.total.toLocaleString("zh-CN")} 个职位比较，全部在此标签页内运行。`):t("Jobs are loading…","正在读取职位…")}</p></div><button className="primary" disabled={reading} onClick={confirm}>{reading ? t("Comparing…", "正在比较…") : t("Show my matches", "查看我的匹配")}</button></div>
        {progress && <div role="status" className="flex flex-col gap-2"><div className="progress" aria-hidden="true"><span style={{width:`${Math.round(100*progress.done/Math.max(1,progress.total))}%`}}/></div><p className="helper">{t(`Comparing ${progress.done.toLocaleString(numberLocale(locale))} of ${progress.total.toLocaleString(numberLocale(locale))} jobs`,`已比较 ${progress.done} / ${progress.total} 个职位`)} · <button type="button" className="text-link" onClick={s.cancelComparison}>{t("Cancel","取消")}</button></p></div>}
      </section>
    </>}
  </div>;
}

const MODES:Record<string,[string,string]>={onsite:["On-site","现场办公"],hybrid:["Hybrid","混合办公"],non_remote:["On-site","现场办公"],remote:["Remote","远程"]};
const LEVELS:Record<string,[string,string]>={student:["Internship / student","实习／学生"],entry:["Entry level","入门级"],senior:["Senior","资深"]};
type JobView=Match["job"]&JobFacts&{source_credit_url?:string;source_credit_name?:string;work_mode?:string};
/** Other locations of the same job, each linking to its own original posting. */
function AlsoIn({ also, locale }: { also: OtherPosting[]; locale: string }) {
  const t = copy(locale), [all, setAll] = useState(false);
  if (!also.length) return null;
  const shown = all ? also : also.slice(0, 4);
  return <p className="job-meta also-in">{t("Also in: ", "其他地点：")}{shown.map((o, i) => <span key={o.job_id}>{i > 0 && <span aria-hidden="true"> · </span>}<a href={o.source_url} target="_blank" rel="noopener noreferrer">{o.location ?? t("location unknown", "地点未知")}</a></span>)}{also.length > shown.length && <> <button type="button" className="text-link" onClick={() => setAll(true)}>{t(`+${also.length - shown.length} more`, `另有 ${also.length - shown.length} 个`)}</button></>}</p>;
}

function MatchRow({ match, checked, onToggle, locale }: { match: Match & { also?: OtherPosting[] }; checked: boolean; onToggle: () => void; locale: string }) {
  const job = match.job as JobView, t = copy(locale), zh = locale === "zh", [open, setOpen] = useState(false);
  const id = "pick-" + job.job_id.replace(/[^a-zA-Z0-9_-]/g, "_"), fit = match.fit, conflict = match.known_conflicts.length > 0;
  const mode = job.work_mode && MODES[job.work_mode], level = LEVELS[jobLevel(job)];
  const top = fit.reasons.filter(r => r.kind === "match").slice(0, 2);
  return <li className={"match-row band-" + fit.band + (checked ? " selected" : "")} data-job-id={job.job_id}>
    <input id={id} type="checkbox" checked={checked} onChange={onToggle} aria-label={t("Select ", "选择 ") + job.title}/>
    <div className="score" style={{"--value": fit.score} as CSSProperties} role="img" aria-label={t(`Match score ${fit.score} of 100`, `匹配分 ${fit.score}/100`)}><span>{fit.score}</span></div>
    <div className="match-main">
      <span className={"match-band band-" + fit.band}>{conflict ? t("Known conflict", "已知冲突") : pickPair(locale, BAND_LABELS[fit.band])}</span>
      <a className="match-title" href={job.source_url} target="_blank" rel="noopener noreferrer">{job.title}<span className="sr-only">{t(" — opens the original posting in a new tab", " — 在新标签页打开原始职位页")}</span></a>
      <p className="job-meta">{job.company}<span aria-hidden="true">·</span>{job.location ?? t("Location unknown", "地点未知")}{job.source_credit_url ? <><span aria-hidden="true">·</span><a href={job.source_credit_url} target="_blank" rel="noopener noreferrer">{t("via ", "来源：")}{job.source_credit_name}</a></> : <><span aria-hidden="true">·</span>{ATS_LABELS[job.source] ?? job.source}</>}</p>
      {match.also && <AlsoIn also={match.also} locale={locale}/>}
      <div className="reason-preview">{mode && <span className="chip">{pickPair(locale, mode)}</span>}{level && <span className="chip">{pickPair(locale, level)}</span>}{top.map((r, i) => <span key={i} className={"chip good" + (r.ai ? " ai" : "")}>{r.ai ? "✦" : "✓"} {pickPair(locale, [r.en, r.zh])}</span>)}</div>
      <div className="match-why"><button type="button" className="text-link" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? t("Hide details", "收起") : t("Why this match?", "为什么推荐？")}</button>
        {open && <><ul className="reason-list">{fit.reasons.map((r, i) => <li key={i} className={r.kind + (r.ai ? " ai" : "")}>{pickPair(locale, [r.en, r.zh])}</li>)}{match.known_conflicts.map((c, i) => <li key={"c" + i} className="gap">{t(`Language requirement conflict (${c.language}): `, `语言要求冲突（${c.language}）：`)}{c.jd}</li>)}{!fit.reasons.length && <li className="info">{t("No specific signals for this job.", "此职位没有明确的匹配信号。")}</li>}</ul>
          <SourceCredit job={job} locale={locale}/>
          <p className="reason-note">{t("Based on the job’s title, location, work mode and type. Requirements are on the original posting — check them before applying.", "依据职位标题、地点、工作方式和类型。具体要求请在原始职位页核对后再申请。")}</p></>}
      </div>
    </div>
    <div className="match-side"><TrackerControl job={job} locale={locale}/></div>
  </li>;
}

/** Says whether this run used the in-browser AI model or fell back to rules only. */
function AiStatusLine({ status, locale }: { status?: AiRunStatus; locale: string }) {
  const t = copy(locale);
  if (!status || status.state === "off") return null;
  return status.state === "used"
    ? <p className="helper ai-status">✦ {t(`AI matching on: the ${status.model} language model compared your target roles with ${status.covered.toLocaleString(numberLocale(locale))} job titles by meaning (also across languages). It ran in this tab; your CV was not sent anywhere.`, `AI 匹配已开启：${status.model} 语言模型按语义（含跨语言）将你的目标岗位与 ${status.covered.toLocaleString(numberLocale(locale))} 个职位标题比较。模型在此标签页内运行，简历没有发送到任何地方。`)}</p>
    : <p className="helper ai-status off">{t(`AI matching unavailable (${status.error ?? "model did not load"}) — these results use the rules only.`, `AI 匹配暂不可用（${status.error ?? "模型未能加载"}），以下结果仅基于规则。`)}</p>;
}

/** Shown when the background job pool moved on since this comparison ran. */
function PoolChanged() {
  const s = useSession(), t = copy(s.locale), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (!s.run || !s.feed || !s.profile || s.feed.snapshot_id === s.run.snapshot_id) return null;
  async function again() {
    if (!s.profile || !s.feed) return;
    setBusy(true); setError("");
    try { s.setRun(await s.compare(s.profile, s.feed, performance.now())); }
    catch (e) { setError(e instanceof Error ? e.message : t("Comparison failed. Please retry.", "比较失败，请重试。")); }
    finally { setBusy(false); }
  }
  return <div className="notice action-row" role="status"><p>{t(`New jobs are available (${s.feed.total.toLocaleString(numberLocale(s.locale))} now). Your list is from the earlier update.`, `有新职位（当前 ${s.feed.total} 个），你的列表来自上次更新。`)}</p><button type="button" className="primary compact" disabled={busy} onClick={again}>{busy ? t("Updating…", "正在更新…") : t("Update matches", "更新匹配")}</button>{error && <p role="alert" className="error mt-2">{error}</p>}</div>;
}

const BATCH_SIZES = [30, 50, 100, 200, 300] as const;
function BatchResults({ matches, total, locale }: { matches: Match[]; total: number; locale: string }) {
  const t = copy(locale), app = useApplications();
  const [size, setSize] = useState<number>(50), [page, setPage] = useState(0);
  const [hideTracked, setHideTracked] = useState(false), [selected, setSelected] = useState<Set<string>>(() => new Set()), [message, setMessage] = useState("");
  const tracked = new Set(app.records.map(r => r.job_id).filter((v): v is string => !!v));
  const pool = hideTracked ? matches.filter(m => !tracked.has(m.job.job_id)) : matches;
  const pageCount = Math.max(1, Math.ceil(pool.length / size)), currentPage = Math.min(page, pageCount - 1), offset = currentPage * size;
  const batch = pool.slice(offset, offset + size);
  // Filters and tracker changes can shrink the pool; always make the first batch reachable.
  useEffect(()=>{setPage(0);setSelected(new Set());},[matches,hideTracked,size]);
  const picked = batch.filter(m => selected.has(m.job.job_id)), allPicked = batch.length > 0 && picked.length === batch.length;
  const toggle = (id: string) => setSelected(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const go = (n: number) => { setPage(n); setSelected(new Set()); window.scrollTo({ top: 0, behavior: "smooth" }); };
  function bulk(status: "to_apply" | "applied") {
    if (!picked.length) return;
    app.setStatusForJobs(picked.map(m => m.job), status);
    setMessage(status === "applied" ? t(`${picked.length} jobs marked as applied.`, `已将 ${picked.length} 个职位标记为已申请。`) : t(`${picked.length} jobs saved.`, `已保存 ${picked.length} 个职位。`));
    setSelected(new Set());
  }
  return <>
    <div className="match-actions" role="toolbar" aria-label={t("Bulk actions", "批量操作")}>
      <label className="batch-check"><input type="checkbox" checked={allPicked} ref={el => { if (el) el.indeterminate = picked.length > 0 && !allPicked; }} onChange={() => setSelected(allPicked ? new Set() : new Set(batch.map(m => m.job.job_id)))}/>{t("Select page", "全选本页")}</label>
      <span className="helper">{picked.length ? t(`${picked.length} selected`, `已选 ${picked.length} 个`) : t(`${pool.length.toLocaleString(numberLocale(locale))} jobs · page ${currentPage + 1} of ${pageCount}`, `${pool.length} 个职位 · 第 ${currentPage + 1}/${pageCount} 页`)}</span>
      <button type="button" className="secondary compact" disabled={!picked.length} onClick={() => bulk("to_apply")}>{t("Save", "保存")}</button>
      <button type="button" className="primary compact" disabled={!picked.length} onClick={() => bulk("applied")}>{t("Mark applied", "标记已申请")}</button>
    </div>
    {message && <p role="status" className="notice">{message} <Link className="text-link" href={`/${locale}/applications`}>{t("Open applications", "打开申请记录")}</Link></p>}
    <ol className="match-list" aria-label={t("Matched jobs", "匹配职位")}>{batch.map(m => <MatchRow key={m.job.job_id} match={m} checked={selected.has(m.job.job_id)} onToggle={() => toggle(m.job.job_id)} locale={locale}/>)}</ol>
    <nav className="pager" aria-label={t("Result pages", "结果分页")}>
      <button type="button" className="secondary compact" disabled={currentPage===0} onClick={()=>go(currentPage-1)}>{t("Previous", "上一页")}</button>
      <span className="helper" role="status">{t(`${pool.length ? offset+1 : 0}–${offset+batch.length} of ${pool.length.toLocaleString(numberLocale(locale))}`, `${pool.length ? offset+1 : 0}–${offset+batch.length} / ${pool.length}`)}</span>
      <button type="button" className="secondary compact" disabled={currentPage+1>=pageCount} onClick={()=>go(currentPage+1)}>{t("Next", "下一页")}</button>
      <label className="batch-check">{t("Per page", "每页")}<select className="status-select" value={size} onChange={e => setSize(Number(e.target.value))}>{BATCH_SIZES.map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      <label className="batch-check"><input type="checkbox" checked={hideTracked} onChange={e => setHideTracked(e.target.checked)}/>{t(`Hide saved (${tracked.size})`, `隐藏已保存（${tracked.size}）`)}</label>
    </nav>
    <p className="helper" style={{textAlign:"center"}}>{t(`${total.toLocaleString(numberLocale(locale))} jobs compared. Open a job to apply on its original site, then mark it applied — CareerMatch never applies for you.`, `共比较 ${total} 个职位。请在原始网站申请后再标记为已申请，CareerMatch 不会代你申请。`)}</p>
  </>;
}

export function CandidateMatches({ locale }: { locale: string }) {
  const s = useSession(), t = copy(locale), zh = locale === "zh";
  // All pages share one root, so Next.js keeps the scroll position: start each result list at the top.
  useEffect(() => { window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior }); }, [s.run?.run_id]);
  const [query, setQuery] = useState(""), [locationSearch, setLocationSearch] = useState(""), [band, setBand] = useState<FitBand | "all">("all"), [mode, setMode] = useState("all"), [level, setLevel] = useState("all");
  const all = s.run?.matches ?? [];
  const allMatches = useMemo(() => all.filter(m => !m.known_conflicts.length), [all]), allConflicts = useMemo(() => all.filter(m => m.known_conflicts.length), [all]);
  const contains = (raw: string, value: string) => raw.toLowerCase().includes(value.trim().toLowerCase());
  const facetOk = (m: Match) => { const job = m.job as JobView; return contains(job.title + " " + job.company, query) && contains(job.location ?? "", locationSearch) && (mode === "all" || (mode === "remote" ? job.work_mode === "remote" : job.work_mode !== "remote")) && (level === "all" || jobLevel(job) === level); };
  // Group after the facets, so a location search still finds a job posted in several cities.
  const faceted = useMemo(() => groupMatches(allMatches.filter(facetOk)), [allMatches, query, locationSearch, mode, level]);
  const strongJobs = useMemo(() => groupMatches(allMatches).filter(m => m.fit.band === "strong" || m.fit.band === "good").length, [allMatches]);
  const counts = useMemo(() => Object.fromEntries((["strong", "good", "fair", "low"] as FitBand[]).map(b => [b, faceted.filter(m => m.fit.band === b).length])) as Record<FitBand, number>, [faceted]);
  const matches = band === "all" ? faceted : faceted.filter(m => m.fit.band === band);
  const filtered = !!(query.trim() || locationSearch.trim() || mode !== "all" || level !== "all" || band !== "all");
  const reset = () => { setQuery(""); setLocationSearch(""); setBand("all"); setMode("all"); setLevel("all"); };
  if (!s.run) return <div className="page-stack"><header className="page-header center"><h1>{t("Your matches", "你的匹配")}</h1><Steps current={3} locale={locale}/></header><section className="panel empty-state"><span className="empty-symbol" aria-hidden="true">↗</span><h2>{s.feedLoading ? t("Updating your matches", "正在更新匹配") : t("No matches yet", "还没有匹配结果")}</h2><p>{t("Add your CV and check your profile — your ranked jobs appear here.", "添加简历并核对资料后，排序好的职位会显示在这里。")}</p><Link className="primary" href={"/" + locale + "/upload"}>{t("Add your CV", "添加简历")}</Link></section></div>;
  const feed = s.run.feed, strong = strongJobs;
  return <div className="page-stack">
    <header className="page-header"><div className="page-title-row"><div><h1>{t("Your matches", "你的匹配")}</h1><p>{t(`${strong.toLocaleString(numberLocale(locale))} strong or good matches out of ${allMatches.length.toLocaleString(numberLocale(locale))} jobs, ranked for your profile.`, `在 ${allMatches.length} 个职位中，有 ${strong} 个高度或较为匹配，已按你的资料排序。`)}</p></div><Link className="secondary" href={"/" + locale + "/upload"}>{t("Edit profile", "修改资料")}</Link></div><SourceStatusLine/><AiStatusLine status={s.run.ai} locale={locale}/></header>
    <PoolChanged/>
    {feed.status === "expired" && <p role="alert" className="error">{t("Job sources are unavailable right now — this is not a zero-job result. Try again shortly.", "职位来源暂时不可用，并非没有职位，请稍后重试。")}</p>}
    <section className="panel match-toolbar" aria-label={t("Filter matches", "筛选匹配")}>
      <div className="segmented" role="group" aria-label={t("Match strength", "匹配程度")}>
        <button type="button" aria-pressed={band === "all"} onClick={() => setBand("all")}>{t("All", "全部")}<span>{faceted.length.toLocaleString(numberLocale(locale))}</span></button>
        {(["strong", "good", "fair", "low"] as FitBand[]).map(b => <button type="button" key={b} aria-pressed={band === b} onClick={() => setBand(b)}>{pickPair(locale, BAND_LABELS[b])}<span>{counts[b].toLocaleString(numberLocale(locale))}</span></button>)}
      </div>
      <div className="match-filters">
        <label className="field">{t("Search", "搜索")}<input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t("Title or company", "职位或公司")}/></label>
        <label className="field">{t("Location", "地点")}<input list="browse-locations" value={locationSearch} onChange={e => setLocationSearch(e.target.value)} placeholder={t("Anywhere", "不限")}/></label>
        <label className="field">{t("Work mode", "工作方式")}<select value={mode} onChange={e => setMode(e.target.value)}><option value="all">{t("Any", "不限")}</option><option value="office">{t("On-site / hybrid", "现场／混合")}</option><option value="remote">{t("Remote", "远程")}</option></select></label>
        <label className="field">{t("Level", "级别")}<select value={level} onChange={e => setLevel(e.target.value)}><option value="all">{t("Any", "不限")}</option><option value="student">{t("Internship / student", "实习／学生")}</option><option value="entry">{t("Entry level", "入门级")}</option><option value="open">{t("Not stated", "未注明")}</option><option value="senior">{t("Senior", "资深")}</option></select></label>
      </div>
      <datalist id="browse-locations">{[...new Set(all.map(m => m.job.location).filter((l): l is string => !!l))].slice(0, 400).map(l => <option key={l} value={l}/>)}</datalist>
      {filtered && <button type="button" className="text-link" style={{alignSelf: "flex-start"}} onClick={reset}>{t("Clear filters", "清除筛选")}</button>}
    </section>
    {matches.length > 0 && <BatchResults matches={matches} total={allMatches.length} locale={locale}/>}
    {!matches.length && feed.status !== "expired" && <section className="panel empty-state"><h2>{filtered ? t("No jobs match these filters", "没有符合筛选条件的职位") : t("No current jobs", "当前没有职位")}</h2><p>{filtered ? t("Try broader filters.", "请放宽筛选条件。") : t("The connected sources returned no current posts. Try again later.", "已接入来源暂时没有职位，请稍后再试。")}</p>{filtered && <button className="secondary" onClick={reset}>{t("Clear filters", "清除筛选")}</button>}</section>}
    {allConflicts.length > 0 && <details className="panel conflict-section"><summary>{t(`Excluded for a stated language requirement (${allConflicts.length})`, `因明确的语言要求被排除（${allConflicts.length}）`)}</summary><ol className="match-list mt-4">{allConflicts.map(m => <MatchRow key={m.job.job_id} match={m} checked={false} onToggle={() => {}} locale={locale}/>)}</ol></details>}
  </div>;
}
export function PrivacyPanel() {
  const s = useSession(), t = copy(s.locale);
  if(PUBLIC_BETA)return <PublicPrivacy locale={s.locale} clear={s.clear} local={LOCAL_LICENSED}/>;
  return <div className="page-stack"><header className="page-header"><h1>{t("Your data, your control.", "你的数据，由你掌控。")}</h1><p>{t("How CareerMatch handles your information.", "了解 CareerMatch 如何处理你的信息。")}</p></header><section className="panel privacy-panel">
    <div><h2>{t("Your CV stays in this tab", "简历只保留在当前标签页")}</h2><p>{t("CV text, your edited profile and matches stay in this tab’s memory. They are not saved to browser storage or sent to a server or AI service.", "简历文字、修改后的资料及匹配结果只保留在当前标签页内存中，不保存到浏览器存储，也不发送给服务器或 AI 服务。")}</p></div>
    <div><h2>{t("Jobs are requested separately", "职位单独获取")}</h2><p>{t("Job requests never contain your CV or profile. Matching happens in your browser.", "职位请求不包含简历或资料，匹配在你的浏览器中完成。")}</p></div>
    <div><h2>{t("Your application tracker stays on this device", "申请记录只保存在本设备")}</h2><p>{t("Applications are saved in this browser’s local storage: titles, companies, links, statuses, dates and your notes — never your CV. Delete them any time on the Applications page.", "申请记录保存在此浏览器的本地存储中，包括职位名称、公司、链接、状态、日期和备注，不包含简历。可随时在申请记录页面删除。")}</p></div>
    <div><h2>{t("Clear whenever you like", "随时清除")}</h2><p>{t("Clearing removes the current CV, profile and matches. Reloading starts a new session too.", "清除会移除当前简历、资料和匹配结果；重新加载页面也会开始新的会话。")}</p><button className="primary mt-4" onClick={s.clear}>{t("Clear session", "清除会话")}</button></div>
  </section></div>;
}
