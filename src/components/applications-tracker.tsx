"use client";

import {useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent} from "react";
import {translator,numberLocale} from "@/lib/translate";
import Link from "next/link";
import {APPLICATION_STATUSES, LICENSED_SOURCES, toCSV, todayISO, useApplications, type ApplicationRecord, type ApplicationStatus, type JobLike} from "@/lib/applications";

const copy = translator;
export function statusLabel(status: ApplicationStatus, locale: string) {
  const t = copy(locale);
  return {to_apply: t("Saved", "已保存"), applied: t("Applied", "已申请"), interview: t("Interview", "面试"), offer: t("Offer", "录用"), rejected: t("Rejected", "未通过"), withdrawn: t("Withdrawn", "已放弃")}[status];
}
function StatusSelect({value, onChange, locale, label}: {value: ApplicationStatus; onChange: (s: ApplicationStatus) => void; locale: string; label: string}) {
  return <select className={"status-select status-" + value} aria-label={label} value={value} onChange={e => onChange(e.target.value as ApplicationStatus)}>
    {APPLICATION_STATUSES.map(s => <option key={s} value={s}>{statusLabel(s, locale)}</option>)}
  </select>;
}

/** Per-job tracker control used in match lists and on the map. */
export function TrackerControl({job, locale}: {job: JobLike; locale: string}) {
  const t = copy(locale), app = useApplications();
  const record = app.records.find(r => r.job_id === job.job_id);
  if (record) return <StatusSelect value={record.status} locale={locale} label={t("Application status for ", "申请状态：") + job.title} onChange={status => app.update(record.id, {status})}/>;
  return <div className="tracker-buttons">
    <button type="button" className="ghost secondary compact" onClick={() => app.addJobs([job], "to_apply")}>{t("Save", "保存")}</button>
    <button type="button" className="secondary compact" onClick={() => app.addJobs([job], "applied")}>{t("Applied", "已申请")}</button>
  </div>;
}

function downloadCSV(records: ApplicationRecord[], locale: string) {
  const blob = new Blob([toCSV(records, s => statusLabel(s, locale))], {type: "text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = `careermatch-applications-${todayISO()}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const CLOSED: ApplicationStatus[] = ["rejected", "withdrawn"];
const PIPELINE: ApplicationStatus[] = ["to_apply", "applied", "interview", "offer"];
const COLUMNS = [...PIPELINE, "closed"] as const;
type Column = typeof COLUMNS[number];
const columnOf = (s: ApplicationStatus): Column => CLOSED.includes(s) ? "closed" : s as Column;
const addDays = (iso: string, days: number) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + days); return todayISO(d); };
function shortDate(iso: string, locale: string) { return new Date(iso + "T12:00:00").toLocaleDateString(numberLocale(locale), {day: "numeric", month: "short"}); }

export function ApplicationsTracker({locale}: {locale: string}) {
  const t = copy(locale), app = useApplications();
  const [view, setView] = useState<"board" | "list">("board"), [query, setQuery] = useState("");
  const [sort, setSort] = useState<"added" | "applied" | "deadline" | "company">("added");
  const [adding, setAdding] = useState(false), [formError, setFormError] = useState("");
  const titleInput = useRef<HTMLInputElement>(null);
  const today = todayISO(), soon = addDays(today, 7);
  const counts = useMemo(() => Object.fromEntries(APPLICATION_STATUSES.map(s => [s, app.records.filter(r => r.status === s).length])) as Record<ApplicationStatus, number>, [app.records]);
  const sent = counts.applied + counts.interview + counts.offer + counts.rejected;
  const responses = counts.interview + counts.offer + counts.rejected;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = app.records.filter(r => !q || [r.title, r.company, r.location ?? "", r.notes].join(" ").toLowerCase().includes(q));
    const key = (r: ApplicationRecord) => sort === "applied" ? r.applied_on ?? "" : sort === "deadline" ? r.deadline_on ?? "9999" : sort === "company" ? r.company.toLowerCase() : r.added_at;
    return [...list].sort((a, b) => sort === "company" || sort === "deadline" ? key(a).localeCompare(key(b)) : key(b).localeCompare(key(a)));
  }, [app.records, query, sort]);
  // Everything with a date in the next 7 days, or overdue, that is still open.
  const upNext = useMemo(() => app.records.filter(r => !CLOSED.includes(r.status) && r.status !== "offer").flatMap(r => [
    r.deadline_on && r.status === "to_apply" ? {r, date: r.deadline_on, what: t("Application deadline", "申请截止")} : null,
    r.interview_on && r.interview_on >= today ? {r, date: r.interview_on, what: t("Interview", "面试")} : null,
    r.follow_up_on ? {r, date: r.follow_up_on, what: t("Follow up", "跟进")} : null,
  ]).filter((x): x is {r: ApplicationRecord; date: string; what: string} => !!x && x.date <= soon).sort((a, b) => a.date.localeCompare(b.date)), [app.records, today, soon, locale]);

  function addManual(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget), title = String(form.get("title") ?? "").trim(), company = String(form.get("company") ?? "").trim(), url = String(form.get("url") ?? "").trim();
    if (!title && !company) { setFormError(t("Enter at least a job title or a company.", "请至少填写职位名称或公司。")); return; }
    if (url && !/^https?:\/\//i.test(url)) { setFormError(t("The link must start with https:// or http://", "链接需以 https:// 或 http:// 开头。")); return; }
    const status = String(form.get("status")) as ApplicationStatus;
    const rec = app.addManual({title, company, location: String(form.get("location") ?? ""), url, status, applied_on: status === "to_apply" ? null : String(form.get("applied_on") ?? "") || null, deadline_on: String(form.get("deadline_on") ?? "") || null, notes: String(form.get("notes") ?? "")});
    if (!rec) { setFormError(t("The tracker is full (5000 records). Remove old entries first.", "记录已满（5000 条），请先删除旧记录。")); return; }
    e.currentTarget.reset(); setFormError(""); setAdding(false);
  }
  function clearAll() {
    if (window.confirm(t(`Delete all ${app.records.length} applications from this browser? This cannot be undone.`, `确定从此浏览器删除全部 ${app.records.length} 条申请记录吗？此操作无法撤销。`))) app.clear();
  }
  const licensed = app.records.some(r => LICENSED_SOURCES.includes(r.source ?? ""));

  return <div className="page-stack tracker-page">
    <header className="page-header"><div className="page-title-row"><div><h1>{t("Applications", "申请记录")}</h1><p>{t("Every application in one place — saved only in this browser.", "所有申请集中管理，只保存在此浏览器中。")}</p></div><div className="action-row"><button type="button" className="primary" aria-expanded={adding} onClick={() => { setAdding(v => !v); setTimeout(() => titleInput.current?.focus(), 0); }}>{t("Add application", "添加申请")}</button></div></div></header>
    {!app.persistent && <p role="alert" className="error">{t("Browser storage is unavailable (for example in a private window). Records disappear when this tab closes — export a CSV to keep them.", "浏览器存储不可用（例如无痕模式），关闭标签页后记录会丢失，请导出 CSV 保存。")}</p>}

    {adding && <form className="panel tracker-form" onSubmit={addManual} aria-label={t("Add an application", "添加申请")}>
      <h2>{t("Add a job you found elsewhere", "添加在其他地方找到的职位")}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="field">{t("Job title", "职位名称")}<input ref={titleInput} name="title" maxLength={240} autoComplete="off"/></label>
        <label className="field">{t("Company", "公司")}<input name="company" maxLength={160} autoComplete="off"/></label>
        <label className="field">{t("Location", "地点")}<input name="location" maxLength={500} autoComplete="off"/></label>
        <label className="field">{t("Link (optional)", "链接（选填）")}<input name="url" type="url" inputMode="url" maxLength={1800} placeholder="https://" autoComplete="off"/></label>
        <label className="field">{t("Status", "状态")}<select name="status" defaultValue="applied">{APPLICATION_STATUSES.map(s => <option key={s} value={s}>{statusLabel(s, locale)}</option>)}</select></label>
        <div className="grid gap-4 grid-cols-2"><label className="field">{t("Applied on", "申请日期")}<input name="applied_on" type="date" defaultValue={today}/></label><label className="field">{t("Deadline", "截止日期")}<input name="deadline_on" type="date"/></label></div>
      </div>
      <label className="field">{t("Notes", "备注")}<textarea name="notes" rows={2} maxLength={2000}/></label>
      {formError && <p role="alert" className="error">{formError}</p>}
      <div className="action-row"><button type="submit" className="primary compact">{t("Add", "添加")}</button><button type="button" className="text-link" onClick={() => { setAdding(false); setFormError(""); }}>{t("Cancel", "取消")}</button></div>
    </form>}

    {!app.records.length ? <section className="panel empty-state"><span className="empty-symbol" aria-hidden="true">✓</span><h2>{t("No applications yet", "还没有申请记录")}</h2><p>{t("Save jobs from your matches or the map, or add one you found elsewhere.", "在匹配结果或地图中保存职位，或手动添加在别处找到的职位。")}</p><Link className="primary" href={`/${locale}/matches`}>{t("See your matches", "查看匹配")}</Link></section>
    : <>
      <div className="tracker-stats">
        <div className="tracker-stat"><strong>{counts.to_apply}</strong><span>{t("Saved, not applied", "已保存未申请")}</span></div>
        <div className="tracker-stat"><strong>{sent}</strong><span>{t("Applications sent", "已发出申请")}</span></div>
        <div className="tracker-stat"><strong>{counts.interview}</strong><span>{t("Interviews", "面试中")}</span></div>
        <div className="tracker-stat"><strong>{sent ? Math.round(100 * responses / sent) + "%" : "—"}</strong><span>{t("Response rate", "回复率")}</span></div>
      </div>
      {upNext.length > 0 && <section className="panel upnext" aria-labelledby="upnext-heading"><h2 id="upnext-heading">{t("Up next", "近期待办")}</h2><ul>{upNext.slice(0, 8).map(({r, date, what}) => <li key={r.id + what} className={date < today ? "overdue" : undefined}><span><strong>{what}</strong> · {r.title || r.company}{r.company && r.title ? " · " + r.company : ""}</span><time dateTime={date}>{date < today ? t("Overdue · ", "已逾期 · ") : date === today ? t("Today · ", "今天 · ") : ""}{shortDate(date, locale)}</time></li>)}</ul></section>}
      <div className="tracker-toolbar">
        <div className="segmented" role="group" aria-label={t("View", "视图")}><button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>{t("Board", "看板")}</button><button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>{t("List", "列表")}</button></div>
        <label className="grow"><span className="sr-only">{t("Search", "搜索")}</span><input className="input" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t("Search title, company or notes", "搜索职位、公司或备注")}/></label>
        {view === "list" && <label className="batch-check">{t("Sort", "排序")}<select className="status-select" value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="added">{t("Recently added", "最近添加")}</option><option value="applied">{t("Applied date", "申请日期")}</option><option value="deadline">{t("Deadline", "截止日期")}</option><option value="company">{t("Company A–Z", "公司 A–Z")}</option></select></label>}
        <div className="tracker-actions"><button type="button" className="secondary compact" onClick={() => downloadCSV(rows.length ? rows : app.records, locale)}>{t("Export CSV", "导出 CSV")}</button></div>
      </div>
      {licensed && <p className="helper">{t("For jobs from licensed feeds, the CSV contains your status, dates, notes and the link — not the job’s title or company.", "来自授权数据源的职位，CSV 只包含你的状态、日期、备注和链接，不含职位名称与公司。")}</p>}
      {view === "board" ? <Board records={rows} locale={locale} today={today}/> : <>
        <div className="tracker-table-wrap" tabIndex={0} aria-label={t("Application records", "申请记录")}>
          <table className="tracker-table">
            <thead><tr><th scope="col">{t("Job", "职位")}</th><th scope="col">{t("Status", "状态")}</th><th scope="col">{t("Applied", "申请日期")}</th><th scope="col">{t("Deadline", "截止")}</th><th scope="col">{t("Interview", "面试")}</th><th scope="col">{t("Follow up", "跟进")}</th><th scope="col">{t("Notes", "备注")}</th><th scope="col"><span className="sr-only">{t("Actions", "操作")}</span></th></tr></thead>
            <tbody>{rows.map(r => <TrackerRow key={r.id} record={r} locale={locale} today={today}/>)}</tbody>
          </table>
        </div>
        {!rows.length && <p className="helper">{t("No applications match this search.", "没有符合搜索的记录。")}</p>}
      </>}
      <details className="tracker-danger"><summary>{t("Delete all applications", "删除全部记录")}</summary><p className="helper mt-2">{t("Removes every application from this browser. Clearing your session does not touch this list.", "从此浏览器删除全部申请记录。清除会话不会影响此列表。")}</p><button type="button" className="secondary compact mt-3" onClick={clearAll}>{t("Delete all", "全部删除")}</button></details>
    </>}
  </div>;
}

function Board({records, locale, today}: {records: ApplicationRecord[]; locale: string; today: string}) {
  const t = copy(locale), app = useApplications(), [over, setOver] = useState<Column | null>(null);
  const titles: Record<string, string> = {to_apply: statusLabel("to_apply", locale), applied: statusLabel("applied", locale), interview: statusLabel("interview", locale), offer: statusLabel("offer", locale), closed: t("Closed", "已结束")};
  function drop(e: DragEvent<HTMLElement>, column: Column) {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer.getData("text/plain"), record = records.find(r => r.id === id);
    if (record && columnOf(record.status) !== column) app.update(id, {status: column === "closed" ? "rejected" : column});
  }
  return <div className="board" aria-label={t("Application board", "申请看板")}>
    {COLUMNS.map(column => { const cards = records.filter(r => columnOf(r.status) === column); return (
      <section key={column} className={"board-col" + (over === column ? " drop-target" : "")} aria-label={titles[column]} onDragOver={e => { e.preventDefault(); setOver(column); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }} onDrop={e => drop(e, column)}>
        <h3>{titles[column]}<span>{cards.length}</span></h3>
        {cards.map(r => <BoardCard key={r.id} record={r} locale={locale} today={today}/>)}
        {!cards.length && <p className="board-empty">{t("Drag a card here", "把卡片拖到这里")}</p>}
      </section>); })}
  </div>;
}
function BoardCard({record: r, locale, today}: {record: ApplicationRecord; locale: string; today: string}) {
  const t = copy(locale), app = useApplications(), stage = PIPELINE.indexOf(r.status);
  const move = (delta: number) => app.update(r.id, {status: PIPELINE[stage + delta]});
  return <article className="board-card" draggable onDragStart={e => { e.dataTransfer.setData("text/plain", r.id); e.dataTransfer.effectAllowed = "move"; }}>
    {r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title || t("Untitled job", "未命名职位")}</a> : <strong>{r.title || t("Untitled job", "未命名职位")}</strong>}
    <p>{r.company}{r.location ? " · " + r.location : ""}</p>
    <div className="card-dates">
      {r.deadline_on && r.status === "to_apply" && <span className={"chip" + (r.deadline_on < today ? " warn" : "")}>{t("Due ", "截止 ")}{shortDate(r.deadline_on, locale)}</span>}
      {r.interview_on && <span className="chip good">{t("Interview ", "面试 ")}{shortDate(r.interview_on, locale)}</span>}
      {r.applied_on && r.status !== "to_apply" && <span className="chip">{t("Applied ", "申请于 ")}{shortDate(r.applied_on, locale)}</span>}
    </div>
    {CLOSED.includes(r.status) ? <StatusSelect value={r.status} locale={locale} label={t("Status for ", "状态：") + (r.title || r.company)} onChange={status => app.update(r.id, {status})}/>
      : <div className="card-move"><button type="button" disabled={stage <= 0} aria-label={t("Move back", "移回上一阶段")} onClick={() => move(-1)}>←</button><button type="button" aria-label={t("Mark closed", "标记为已结束")} onClick={() => app.update(r.id, {status: "rejected"})}>{t("Close", "结束")}</button><button type="button" disabled={stage >= PIPELINE.length - 1} aria-label={t("Move forward", "移到下一阶段")} onClick={() => move(1)}>→</button></div>}
  </article>;
}

function TrackerRow({record: r, locale, today}: {record: ApplicationRecord; locale: string; today: string}) {
  const t = copy(locale), app = useApplications();
  const [notes, setNotes] = useState(r.notes);
  // Another tab (or a bulk action) may change the stored note while this row is mounted.
  useEffect(() => { setNotes(r.notes); }, [r.notes]);
  const overdue = !!r.follow_up_on && r.follow_up_on <= today && !["offer", "rejected", "withdrawn"].includes(r.status);
  const date = (field: "applied_on" | "deadline_on" | "interview_on" | "follow_up_on", label: string, due = false) => <><input type="date" className={"tracker-date" + (due ? " due" : "")} aria-label={label} value={r[field] ?? ""} onChange={e => app.update(r.id, {[field]: e.target.value || null})}/>{due && <p className="due-label">{t("Due", "待处理")}</p>}</>;
  return <tr className={overdue ? "overdue" : undefined}>
    <th scope="row"><div className="tracker-job">{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title || t("Untitled job", "未命名职位")}<span className="sr-only">{t(" (opens a new tab)", "（在新标签页打开）")}</span></a> : <span>{r.title || t("Untitled job", "未命名职位")}</span>}<p>{r.company}{r.location ? " · " + r.location : ""}{r.source === "manual" ? " · " + t("added manually", "手动添加") : ""}</p></div></th>
    <td><StatusSelect value={r.status} locale={locale} label={t("Status for ", "状态：") + (r.title || r.company)} onChange={status => app.update(r.id, {status})}/></td>
    <td>{date("applied_on", t("Applied on", "申请日期"))}</td>
    <td>{date("deadline_on", t("Deadline", "截止日期"), !!r.deadline_on && r.deadline_on < today && r.status === "to_apply")}</td>
    <td>{date("interview_on", t("Interview date", "面试日期"))}</td>
    <td>{date("follow_up_on", t("Follow-up date", "跟进日期"), overdue)}</td>
    <td><textarea className="tracker-notes" rows={1} maxLength={2000} aria-label={t("Notes", "备注")} value={notes} placeholder={t("Contact, salary, next step…", "联系人、薪资、下一步…")} onChange={e => setNotes(e.target.value)} onBlur={() => { if (notes !== r.notes) app.update(r.id, {notes}); }}/></td>
    <td><button type="button" className="tracker-remove" aria-label={t("Remove ", "删除 ") + (r.title || r.company)} onClick={() => app.remove(r.id)}>×</button></td>
  </tr>;
}
