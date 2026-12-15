"use client";

import { useState } from "react";

import {
  PLAN_PRIORITIES,
  PLAN_STATUSES,
  PRIORITY_RANK,
  STATUS_BY_KEY,
  STATUS_RANK,
  MAX_PROJECT_NAME,
  addDays,
  avg,
  completionBlocker,
  daysBetween,
  fmtDate,
  fmtLong,
  isDone,
  isOverdue,
  parseISO,
  progressOf,
  relDays,
  todayISO,
  uid,
  clamp,
  type PlanStatus,
  type PlanTask,
  type PlanWorkstream,
} from "@/lib/planner-types";

import {
  DepTag,
  EMPTY_FILTERS,
  PrioTag,
  StChips,
  StDots,
  StatusLegend,
  StatusPill,
  WsChip,
  allDecisions,
  clickable,
  dueCls,
  filterTasks,
  stById,
  usePlanner,
  vars,
  wsById,
  type SortKey,
} from "./shared";

function wsStats(tasks: PlanTask[], wsId: string) {
  const ts = tasks.filter((t) => t.workstream === wsId);
  return {
    ts,
    n: ts.length,
    done: ts.filter(isDone).length,
    blocked: ts.filter((t) => t.status === "blocked").length,
    late: ts.filter(isOverdue).length,
    pct: Math.round(avg(ts.map(progressOf))),
  };
}

function NewTaskButton() {
  const { setModal } = usePlanner();
  return <button type="button" className="pbtn gold" onClick={() => setModal({ kind: "task", id: null })}>＋ New task</button>;
}

/* ================================================================ DASHBOARD */

export function Dashboard() {
  const ctx = usePlanner();
  const { plan, setModal, go, setFilters, setSortBy } = ctx;
  const T = plan.tasks, m = plan.meta, t = todayISO();
  const pct = Math.round(avg(T.map(progressOf)));
  const C = 2 * Math.PI * 56;

  let phase: React.ReactNode;
  if (m.kickoff && m.firstEvent && m.firstEvent > m.kickoff) {
    const total = daysBetween(m.kickoff, m.firstEvent);
    const pos = clamp(daysBetween(m.kickoff, t) / total, 0, 1) * 100;
    const ticks = [];
    for (let d = 7, wk = 2; d < total; d += 7, wk++) {
      ticks.push(<div key={d} className="tick" style={{ left: `${(d / total) * 100}%` }}><span>W{wk}</span></div>);
    }
    const toEvent = daysBetween(t, m.firstEvent), toKick = daysBetween(t, m.kickoff);
    const eventName = m.firstEventName || "first event";
    phase = (
      <>
        <div className="bigcount">
          {toKick > 0 ? <><em>{toKick}</em> days to kickoff</>
            : toEvent >= 0 ? <><em>{toEvent}</em> days to {eventName}</>
            : "Competition season"}
        </div>
        <div className="sub">
          {toKick > 0
            ? `Pre-season · ${total} days of build between kickoff and ${eventName}`
            : `Build Week ${Math.floor(daysBetween(m.kickoff, t) / 7) + 1} of ${Math.ceil(total / 7)}`}
        </div>
        <div className="phase">
          <div className="fill" style={{ width: `${pos}%` }} />
          {ticks}
          <div className="now" style={{ left: `${pos}%` }}><span>{toKick > 0 ? "Pre-season" : "Today"}</span></div>
        </div>
        <div className="phase-ends">
          <span>Kickoff · <b>{fmtLong(m.kickoff)}</b></span>
          <span>{m.firstEventName || "First event"} · <b>{fmtLong(m.firstEvent)}</b></span>
        </div>
      </>
    );
  } else {
    phase = <div className="sub">Set kickoff and first-event dates under Team &amp; Settings to see the season countdown.</div>;
  }

  const kpiGo = (f: string) => {
    const next = { ...EMPTY_FILTERS };
    if (f === "overdue") next.overdue = true;
    else if (f === "soon") { next.hideDone = true; setSortBy({ key: "due", dir: 1 }); }
    else if (f !== "all") next.status = f;
    setFilters(next);
    go("tasks");
  };
  const kpis: [string, number, string, string][] = [
    ["Tasks", T.length, "var(--electric)", "all"],
    ["Complete", T.filter(isDone).length, "var(--ok)", "done"],
    ["In progress", T.filter((x) => x.status === "in-progress").length, "var(--cyan)", "in-progress"],
    ["Blocked", T.filter((x) => x.status === "blocked").length, "var(--bad)", "blocked"],
    ["Overdue", T.filter(isOverdue).length, "var(--bad)", "overdue"],
    ["Due in 7 days", T.filter((x) => !isDone(x) && x.due && x.due >= t && x.due <= addDays(t, 7)).length, "var(--gold)", "soon"],
  ];

  const upcoming = T.filter((x) => !isDone(x) && x.due).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 8);
  const decs = allDecisions(plan).slice(0, 5);

  return (
    <>
      <div className="view-head">
        <div><h2>Season Dashboard</h2><div className="sub">{m.season || ctx.projectName}</div></div>
        <div className="actions"><NewTaskButton /></div>
      </div>
      <div className="grid">
        <div className="card glow hero">
          <div className="ring">
            <svg width="132" height="132" aria-hidden="true">
              <defs><linearGradient id="planner-ring"><stop offset="0" stopColor="#ffe07a" /><stop offset="1" stopColor="#f0a800" /></linearGradient></defs>
              <circle cx="66" cy="66" r="56" stroke="#13234f" strokeWidth="12" fill="none" />
              <circle cx="66" cy="66" r="56" stroke="url(#planner-ring)" strokeWidth="12" fill="none" strokeLinecap="round"
                strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} style={{ filter: "drop-shadow(0 0 6px rgba(255,199,44,.6))" }} />
            </svg>
            <div className="val"><div><b>{pct}%</b><span>Overall</span></div></div>
          </div>
          <div>{phase}</div>
        </div>

        <div className="grid g-kpi">
          {kpis.map(([l, v, c, f]) => (
            <button type="button" key={l} className="card kpi" style={vars({ "--k": c })} onClick={() => kpiGo(f)}>
              <div className="v" style={{ color: c }}>{v}</div>
              <div className="l">{l}</div>
            </button>
          ))}
        </div>

        <div>
          <div className="card-title" style={{ margin: "6px 0 12px" }}><h3>Workstreams</h3><span className="sub">click a card for details &amp; decisions</span></div>
          <div className="grid g-ws">
            {plan.workstreams.length ? plan.workstreams.map((w) => <WsCard key={w.id} w={w} />) : <div className="card empty">No workstreams yet.</div>}
          </div>
        </div>

        <div className="grid g-2">
          <div className="card">
            <div className="card-title"><h3>Upcoming &amp; overdue</h3><button type="button" className="linkish" onClick={() => go("tasks")}>all tasks →</button></div>
            {upcoming.length ? upcoming.map((x) => {
              const d = parseISO(x.due);
              return (
                <div key={x.id} className="list-row" {...clickable(() => setModal({ kind: "task", id: x.id }))}>
                  <div className={`date-box ${isOverdue(x) ? "late" : ""}`}><b>{d.getDate()}</b><span>{d.toLocaleDateString(undefined, { month: "short" })}</span></div>
                  <div className="grow">
                    <div className="t">{x.title}</div>
                    <div className="meta" style={{ margin: "3px 0 0" }}><WsChip id={x.workstream} /> <StDots ids={x.subteams} /> <span className={dueCls(x)}>{relDays(x.due)}</span></div>
                  </div>
                  <StatusPill k={x.status} />
                </div>
              );
            }) : <div className="empty">Nothing due. 🎉</div>}
          </div>
          <div className="card">
            <div className="card-title"><h3>Sub-team load</h3><span className="sub">tasks by status</span></div>
            {plan.subteams.map((s) => {
              const ts = T.filter((x) => x.subteams.includes(s.id));
              const n = ts.length || 1;
              return (
                <div key={s.id} className="load-row" title={`Show ${s.name} tasks`}
                  {...clickable(() => { setFilters({ ...EMPTY_FILTERS, st: s.id }); go("tasks"); })}>
                  <div className="lname" style={vars({ "--cc": s.color })}><i />{s.name}</div>
                  <div className="stack">
                    {PLAN_STATUSES.map((st) => {
                      const c = ts.filter((x) => x.status === st.k).length;
                      return c ? <div key={st.k} title={`${st.label}: ${c}`} style={{ width: `${(c / n) * 100}%`, background: st.c, boxShadow: `0 0 8px ${st.c}` }} /> : null;
                    })}
                  </div>
                  <div className="lnum">{ts.filter((x) => !isDone(x)).length} open</div>
                </div>
              );
            })}
            <div style={{ marginTop: 12 }}><StatusLegend /></div>
          </div>
        </div>

        <div className="card">
          <div className="card-title"><h3>Recent decisions</h3><button type="button" className="linkish" onClick={() => go("decisions")}>decision log →</button></div>
          {decs.length ? decs.map((d) => (
            <div key={d.srcType + d.srcId + d.id} className="list-row" {...clickable(() => setModal(d.srcType === "ws" ? { kind: "ws", id: d.srcId } : { kind: "task", id: d.srcId }))}>
              <div className="date-box">
                <b>{d.date ? parseISO(d.date).getDate() : "–"}</b>
                <span>{d.date ? parseISO(d.date).toLocaleDateString(undefined, { month: "short" }) : ""}</span>
              </div>
              <div className="grow">
                <div style={{ fontSize: 13 }}>{d.text}</div>
                <div className="meta" style={{ margin: "4px 0 0" }}>
                  <WsChip id={d.wsId} /><span>{d.srcType === "task" ? d.srcName : "Workstream decision"}</span>{d.by ? <span>· {d.by}</span> : null}
                </div>
              </div>
            </div>
          )) : <div className="empty">No decisions logged yet.</div>}
        </div>
      </div>
    </>
  );
}

function WsCard({ w }: { w: PlanWorkstream }) {
  const { plan, setModal } = usePlanner();
  const s = wsStats(plan.tasks, w.id);
  const last = [...w.decisions].sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
  const late = !!w.due && w.status !== "done" && w.due < todayISO();
  return (
    <div className="card ws-card" style={vars({ "--wc": w.color })} {...clickable(() => setModal({ kind: "ws", id: w.id }))}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div className="ws-name"><i />{w.name}</div>
        <span style={{ marginLeft: "auto" }}><StatusPill k={w.status} /></span>
      </div>
      <div className="meta">
        <span>Owner <b>{w.owner || "—"}</b></span>
        <span>Due <b className={late ? "late" : ""}>{fmtDate(w.due)}</b>{w.due ? <span className={late ? "late" : ""}> ({relDays(w.due)})</span> : null}</span>
      </div>
      <div className="bar" style={vars({ "--bc": w.color })}><div style={{ width: `${s.pct}%` }} /></div>
      <div className="meta" style={{ margin: "8px 0 0" }}>
        <span><b>{s.pct}%</b> complete</span><span><b>{s.done}</b>/{s.n} tasks done</span>
        {s.blocked ? <span className="late">{s.blocked} blocked</span> : null}
        {s.late ? <span className="late">{s.late} overdue</span> : null}
      </div>
      {last ? <div className="latest"><span className="lbl">Latest decision · {fmtDate(last.date)}</span>{last.text}</div> : null}
    </div>
  );
}

/* ================================================================ FILTERS */

export function FilterBar({ status = true, count }: { status?: boolean; count: string }) {
  const { plan, filters: f, setFilters } = usePlanner();
  const set = (patch: Partial<typeof f>) => setFilters({ ...f, ...patch });
  return (
    <div className="filters">
      <input className="inp search" placeholder="Search tasks, assignees, notes…" value={f.q} onChange={(e) => set({ q: e.target.value })} aria-label="Search tasks" />
      <select className="inp" value={f.ws} onChange={(e) => set({ ws: e.target.value })} aria-label="Workstream">
        <option value="">All workstreams</option>
        {plan.workstreams.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      <select className="inp" value={f.st} onChange={(e) => set({ st: e.target.value })} aria-label="Sub-team">
        <option value="">All sub-teams</option>
        {plan.subteams.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {status ? (
        <select className="inp" value={f.status} onChange={(e) => set({ status: e.target.value })} aria-label="Status">
          <option value="">Any status</option>
          {PLAN_STATUSES.map((s) => <option key={s.k} value={s.k}>{s.label}</option>)}
        </select>
      ) : null}
      <select className="inp" value={f.pri} onChange={(e) => set({ pri: e.target.value })} aria-label="Priority">
        <option value="">Any priority</option>
        {PLAN_PRIORITIES.map((p) => <option key={p.k} value={p.k}>{p.label}</option>)}
      </select>
      <label className="toggle"><input type="checkbox" checked={f.hideDone} onChange={(e) => set({ hideDone: e.target.checked })} /> Hide done</label>
      <label className="toggle"><input type="checkbox" checked={f.overdue} onChange={(e) => set({ overdue: e.target.checked })} /> Overdue only</label>
      <button type="button" className="pbtn sm ghost" onClick={() => setFilters(EMPTY_FILTERS)}>Clear</button>
      <span className="count-note">{count}</span>
    </div>
  );
}

/* ================================================================ TASKS */

export function TasksView() {
  const { plan, filters, sortBy, setSortBy, setModal, commit, toast } = usePlanner();
  const rows = filterTasks(plan, filters);
  const { key: k, dir } = sortBy;
  const val = (t: PlanTask): string | number => {
    switch (k) {
      case "title": return t.title.toLowerCase();
      case "ws": return wsById(plan, t.workstream)?.name.toLowerCase() || "~";
      case "assignee": return (t.assignee || "~").toLowerCase();
      case "start": return t.start || "9999";
      case "due": return t.due || "9999";
      case "status": return STATUS_RANK[t.status];
      case "priority": return PRIORITY_RANK[t.priority];
      case "progress": return progressOf(t);
    }
  };
  rows.sort((a, b) => {
    const x = val(a), y = val(b);
    return (x < y ? -1 : x > y ? 1 : 0) * dir || (a.due || "9").localeCompare(b.due || "9");
  });

  const th = (id: SortKey, label: string) => (
    <th key={id} className={`sortable ${k === id ? "sorted" : ""}`} aria-sort={k === id ? (dir > 0 ? "ascending" : "descending") : undefined}
      onClick={() => setSortBy(k === id ? { key: id, dir: dir > 0 ? -1 : 1 } : { key: id, dir: 1 })}>
      {label}{k === id ? (dir > 0 ? " ▲" : " ▼") : ""}
    </th>
  );

  const setStatus = (id: string, s: PlanStatus) => {
    const cur = plan.tasks.find((x) => x.id === id);
    const blocked = cur && s === "done" ? completionBlocker(plan.tasks, cur) : null;
    if (blocked) { toast(blocked, true); return; }
    commit((p) => { const t = p.tasks.find((x) => x.id === id); if (t) { t.status = s; if (s === "done") t.progress = 100; } });
  };

  return (
    <>
      <div className="view-head">
        <div><h2>Tasks</h2><div className="sub">Every task with its workstream, sub-team assignments, dates, status and decisions. Click a row to edit.</div></div>
        <div className="actions"><NewTaskButton /></div>
      </div>
      <FilterBar count={`${rows.length} of ${plan.tasks.length} tasks`} />
      {rows.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr>
              {th("title", "Task")}{th("ws", "Workstream")}<th>Sub-teams</th>{th("assignee", "Assigned to")}
              {th("start", "Start")}{th("due", "Due")}{th("status", "Status")}{th("priority", "Priority")}{th("progress", "Progress")}
            </tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className={`row ${isOverdue(t) || t.status === "blocked" ? "flag" : ""}`} onClick={() => setModal({ kind: "task", id: t.id })}>
                  <td>
                    <div className="tt">
                      <button type="button" className="linkish" style={{ color: "var(--text)", fontWeight: 650, fontSize: 14, margin: 0, textAlign: "left" }}
                        onClick={(e) => { e.stopPropagation(); setModal({ kind: "task", id: t.id }); }}>{t.title}</button>{" "}
                      {t.decisions.length ? <span className="dec-ico" title={`${t.decisions.length} decision note(s)`}>◆{t.decisions.length}</span> : null}
                      <DepTag task={t} />
                    </div>
                    {t.description ? <div className="td-desc">{t.description}</div> : null}
                  </td>
                  <td><WsChip id={t.workstream} /></td>
                  <td><StChips ids={t.subteams} /></td>
                  <td>{t.assignee || "—"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDate(t.start)}</td>
                  <td style={{ whiteSpace: "nowrap" }} className={dueCls(t)}>
                    {fmtDate(t.due)}
                    {t.due && !isDone(t) ? <div style={{ fontSize: 11, fontWeight: 500 }} className={dueCls(t) || "sub"}>{relDays(t.due)}</div> : null}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <select className="status-sel" value={t.status} style={vars({ "--sc": STATUS_BY_KEY[t.status].c })} aria-label={`Status of ${t.title}`}
                      onChange={(e) => setStatus(t.id, e.target.value as PlanStatus)}>
                      {PLAN_STATUSES.map((s) => <option key={s.k} value={s.k}>{s.label}</option>)}
                    </select>
                  </td>
                  <td><PrioTag k={t.priority} /></td>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div className="bar mini-bar"><div style={{ width: `${progressOf(t)}%` }} /></div>
                      <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--muted)" }}>{progressOf(t)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="card empty">No tasks match these filters.</div>}
    </>
  );
}

/* ================================================================ BOARD */

export function BoardView() {
  const { plan, filters, setModal, commit, toast } = usePlanner();
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const rows = filterTasks(plan, filters, false).sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.due || "9").localeCompare(b.due || "9")
  );

  const drop = (status: PlanStatus, id: string) => {
    const t = plan.tasks.find((x) => x.id === id);
    if (!t || t.status === status) return;
    const blocked = status === "done" ? completionBlocker(plan.tasks, t) : null;
    if (blocked) { toast(blocked, true); return; }
    commit((p) => { const x = p.tasks.find((y) => y.id === id); if (x) { x.status = status; if (status === "done") x.progress = 100; } });
    toast(`“${t.title}” → ${STATUS_BY_KEY[status].label}`);
  };

  return (
    <>
      <div className="view-head">
        <div><h2>Status Board</h2><div className="sub">Drag cards between columns to update status.</div></div>
        <div className="actions"><NewTaskButton /></div>
      </div>
      <FilterBar status={false} count={`${rows.length} of ${plan.tasks.length} tasks`} />
      <div className="board">
        {PLAN_STATUSES.map((s) => {
          const cs = rows.filter((t) => t.status === s.k);
          return (
            <div key={s.k} className={`col ${over === s.k ? "over" : ""}`} style={vars({ "--sc": s.c })}
              onDragOver={(e) => { if (e.dataTransfer.types.includes("text/planner-task")) { e.preventDefault(); setOver(s.k); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
              onDrop={(e) => { e.preventDefault(); setOver(null); drop(s.k, e.dataTransfer.getData("text/planner-task")); }}>
              <div className="col-h">{s.label}<span className="n">{cs.length}</span></div>
              <div className="col-b">
                {cs.map((t) => (
                  <div key={t.id} draggable className={`kcard ${dragging === t.id ? "dragging" : ""}`}
                    style={vars({ "--wc": wsById(plan, t.workstream)?.color || "#5d6c9c" })}
                    onDragStart={(e) => { e.dataTransfer.setData("text/planner-task", t.id); e.dataTransfer.effectAllowed = "move"; setDragging(t.id); }}
                    onDragEnd={() => setDragging(null)}
                    {...clickable(() => setModal({ kind: "task", id: t.id }))}>
                    <div className="t">{t.title}</div>
                    <div className="row2"><WsChip id={t.workstream} /> <StDots ids={t.subteams} /></div>
                    <div className="row2" style={{ marginTop: 7 }}>
                      <PrioTag k={t.priority} />
                      <span className={dueCls(t)}>{t.due ? `Due ${fmtDate(t.due)}` : "No due date"}</span>
                      {t.decisions.length ? <span className="dec-ico">◆{t.decisions.length}</span> : null}
                      <DepTag task={t} />
                    </div>
                    {t.assignee ? <div className="row2" style={{ marginTop: 5 }}>👤 {t.assignee}</div> : null}
                    {!isDone(t) && progressOf(t) > 0 ? <div className="bar" style={{ marginTop: 8, height: 5 }}><div style={{ width: `${progressOf(t)}%` }} /></div> : null}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/* ================================================================ WORKSTREAMS */

export function WorkstreamsView() {
  const { plan, setModal, setFilters, go } = usePlanner();
  return (
    <>
      <div className="view-head">
        <div><h2>Workstreams</h2><div className="sub">Define the season&apos;s workstreams with owners, due dates, status and decision notes.</div></div>
        <div className="actions"><button type="button" className="pbtn gold" onClick={() => setModal({ kind: "ws", id: null })}>＋ New workstream</button></div>
      </div>
      <div className="grid g-wsfull">
        {plan.workstreams.length ? plan.workstreams.map((w) => {
          const s = wsStats(plan.tasks, w.id);
          const decs = [...w.decisions].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
          const subs = [...new Set(s.ts.flatMap((t) => t.subteams))];
          const late = !!w.due && w.status !== "done" && w.due < todayISO();
          return (
            <div key={w.id} className="card" style={{ ...vars({ "--wc": w.color }), borderTop: `3px solid ${w.color}`, boxShadow: `var(--shadow),0 -6px 24px -12px ${w.color}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div className="ws-name" style={{ fontSize: 19 }}><i />{w.name}</div>
                <StatusPill k={w.status} />
                <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                  <button type="button" className="pbtn sm" onClick={() => { setFilters({ ...EMPTY_FILTERS, ws: w.id }); go("tasks"); }}>View tasks</button>
                  <button type="button" className="pbtn sm" onClick={() => setModal({ kind: "ws", id: w.id })}>Edit</button>
                </div>
              </div>
              {w.description ? <p className="sub" style={{ margin: "10px 0 0", color: "#c4cdea" }}>{w.description}</p> : null}
              <div className="meta">
                <span>Owner <b>{w.owner || "—"}</b></span><span>Start <b>{fmtDate(w.start)}</b></span>
                <span>Due <b className={late ? "late" : ""}>{fmtDate(w.due)}</b>{w.due ? ` (${relDays(w.due)})` : ""}</span>
              </div>
              <div className="bar" style={vars({ "--bc": w.color })}><div style={{ width: `${s.pct}%` }} /></div>
              <div className="meta" style={{ margin: "8px 0 6px" }}>
                <span><b>{s.pct}%</b> complete</span>
                {PLAN_STATUSES.map((st) => {
                  const c = s.ts.filter((x) => x.status === st.k).length;
                  return c ? <span key={st.k} style={{ color: st.c }}>{c} {st.label.toLowerCase()}</span> : null;
                })}
                {s.late ? <span className="late">{s.late} overdue</span> : null}
              </div>
              {subs.length ? <div style={{ margin: "8px 0" }}><StChips ids={subs} /></div> : null}
              <div className="lbl2" style={{ margin: "14px 0 8px", color: "var(--gold)" }}>Decision notes ({decs.length})</div>
              <div className="dlist">
                {decs.length ? decs.map((d) => (
                  <div key={d.id} className="item"><span className="d">{fmtDate(d.date)}</span><span className="x">{d.text}{d.by ? <span className="by">— {d.by}</span> : null}</span></div>
                )) : <div className="sub">No decisions yet.</div>}
              </div>
            </div>
          );
        }) : <div className="card empty">No workstreams yet.</div>}
      </div>
    </>
  );
}

/* ================================================================ DECISIONS */

export function DecisionsView() {
  const { plan, decFilter, setDecFilter, setModal } = usePlanner();
  const q = decFilter.q.toLowerCase();
  const list = allDecisions(plan).filter(
    (d) => (!decFilter.ws || d.wsId === decFilter.ws) && (!q || `${d.text} ${d.by} ${d.srcName}`.toLowerCase().includes(q))
  );
  const first = plan.workstreams[0];
  return (
    <>
      <div className="view-head">
        <div><h2>Decision Log</h2><div className="sub">Every decision note from workstreams and tasks, newest first — the &ldquo;why&rdquo; behind the build.</div></div>
        <div className="actions">
          <button type="button" className="pbtn gold" disabled={!plan.workstreams.length && !plan.tasks.length}
            onClick={() => setModal({ kind: "dec", src: decFilter.ws ? `ws:${decFilter.ws}` : first ? `ws:${first.id}` : `task:${plan.tasks[0]?.id}` })}>
            ＋ Log decision
          </button>
        </div>
      </div>
      <div className="filters">
        <input className="inp search" placeholder="Search decisions…" value={decFilter.q} onChange={(e) => setDecFilter({ ...decFilter, q: e.target.value })} aria-label="Search decisions" />
        <select className="inp" value={decFilter.ws} onChange={(e) => setDecFilter({ ...decFilter, ws: e.target.value })} aria-label="Workstream">
          <option value="">All workstreams</option>
          {plan.workstreams.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <span className="count-note">{list.length} decisions</span>
      </div>
      <div className="card">
        {list.length ? list.map((d) => (
          <div key={d.srcType + d.srcId + d.id} className="dec">
            <div className="dec-date">{d.date ? fmtDate(d.date, { month: "short", day: "numeric", year: "numeric" }) : "undated"}</div>
            <div>
              <div className="dec-text">{d.text}</div>
              <div className="dec-meta">
                <WsChip id={d.wsId} />
                <button type="button" className="src" onClick={() => setModal(d.srcType === "ws" ? { kind: "ws", id: d.srcId } : { kind: "task", id: d.srcId })}>
                  {d.srcType === "ws" ? "Workstream: " : "Task: "}{d.srcName}
                </button>
                {d.by ? <span>· decided by <b style={{ color: "var(--text)" }}>{d.by}</b></span> : null}
                <span className="dec-actions">
                  <button type="button" className="pbtn sm ghost" onClick={() => setModal({ kind: "dec", src: `${d.srcType}:${d.srcId}`, decId: d.id })}>Edit</button>
                </span>
              </div>
            </div>
          </div>
        )) : <div className="empty">No decisions match.</div>}
      </div>
    </>
  );
}

/* ================================================================ SETTINGS */

/** A text box that commits when it loses focus, not on every keystroke. */
function CommitInput({ value, onCommit, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [v, setV] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) { setSeen(value); setV(value); }
  return (
    <input {...rest} value={v} onChange={(e) => setV(e.target.value)}
      onBlur={() => { if (v.trim() !== value) onCommit(v.trim()); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

export function SettingsView() {
  const { plan, commit, projectName, rename, exportJson } = usePlanner();
  const m = plan.meta;
  const setMeta = (k: keyof typeof m) => (v: string) => commit((p) => { p.meta[k] = v; });

  return (
    <>
      <div className="view-head">
        <div><h2>Team &amp; Settings</h2><div className="sub">Project name, team identity, season dates and sub-teams. Changes save automatically.</div></div>
      </div>
      <div className="grid g-2">
        <div className="card">
          <div className="card-title"><h3>Project &amp; season</h3></div>
          <div className="form-grid">
            <div className="fld" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="pl-name">Project name</label>
              <CommitInput id="pl-name" className="inp" value={projectName} maxLength={MAX_PROJECT_NAME}
                onCommit={(v) => { if (v) void rename(v); }} />
            </div>
            <div className="fld"><label htmlFor="pl-tn">Team number</label><CommitInput id="pl-tn" className="inp" value={m.teamNumber} onCommit={setMeta("teamNumber")} /></div>
            <div className="fld"><label htmlFor="pl-tname">Team name</label><CommitInput id="pl-tname" className="inp" value={m.teamName} onCommit={setMeta("teamName")} /></div>
            <div className="fld"><label htmlFor="pl-season">Season label</label><CommitInput id="pl-season" className="inp" value={m.season} onCommit={setMeta("season")} /></div>
            <div className="fld"><label htmlFor="pl-kick">Kickoff date</label>
              <input id="pl-kick" className="inp" type="date" value={m.kickoff} onChange={(e) => setMeta("kickoff")(e.target.value)} /></div>
            <div className="fld"><label htmlFor="pl-evn">First event name</label><CommitInput id="pl-evn" className="inp" value={m.firstEventName} onCommit={setMeta("firstEventName")} /></div>
            <div className="fld"><label htmlFor="pl-ev">First event date</label>
              <input id="pl-ev" className="inp" type="date" value={m.firstEvent} onChange={(e) => setMeta("firstEvent")(e.target.value)} /></div>
          </div>
          <p className="sub" style={{ marginTop: 14 }}>Check the official FIRST season calendar and your event registration, then set the dates here.</p>
        </div>
        <div className="card">
          <div className="card-title">
            <h3>Sub-teams</h3>
            <button type="button" className="pbtn sm" style={{ marginLeft: "auto" }}
              onClick={() => commit((p) => { p.subteams.push({ id: uid("st"), name: "New sub-team", color: "#2f7bff" }); })}>＋ Add sub-team</button>
          </div>
          {plan.subteams.map((s) => (
            <div key={s.id} className="st-row">
              <input type="color" value={s.color} aria-label={`${s.name} colour`}
                onChange={(e) => { const c = e.target.value; commit((p) => { const x = stById(p, s.id); if (x) x.color = c; }); }} />
              <CommitInput className="inp" value={s.name} aria-label="Sub-team name"
                onCommit={(v) => { if (v) commit((p) => { const x = stById(p, s.id); if (x) x.name = v; }); }} />
              <span className="sub">{plan.tasks.filter((t) => t.subteams.includes(s.id)).length} tasks</span>
              <button type="button" className="pbtn sm danger" onClick={() => {
                if (!window.confirm(`Remove sub-team “${s.name}”?`)) return;
                commit((p) => { p.subteams = p.subteams.filter((x) => x.id !== s.id); p.tasks.forEach((t) => { t.subteams = t.subteams.filter((x) => x !== s.id); }); });
              }}>Remove</button>
            </div>
          ))}
          <p className="sub" style={{ marginTop: 12 }}>Removing a sub-team also removes it from any tasks it&apos;s assigned to.</p>
        </div>
      </div>
      <div className="card" style={{ marginTop: 18 }}>
        <div className="card-title"><h3>Your data</h3></div>
        <p className="sub" style={{ marginTop: 0 }}>
          This project is saved to the site as you work — there is nothing to save by hand. <b style={{ color: "var(--text)" }}>Export</b> downloads
          a .json copy you can keep or import as a new project from the Planner home page.
        </p>
        <button type="button" className="pbtn" onClick={exportJson}>Export .json</button>
      </div>
    </>
  );
}
