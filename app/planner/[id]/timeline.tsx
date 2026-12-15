"use client";

import { useLayoutEffect, useRef } from "react";

import {
  STATUS_BY_KEY,
  addDays,
  daysBetween,
  fmtDate,
  fmtLong,
  isOverdue,
  progressOf,
  todayISO,
  type PlanTask,
} from "@/lib/planner-types";

import { FilterBar } from "./views";
import { DepTag, StDots, StatusLegend, clickable, filterTasks, usePlanner, vars, wsById } from "./shared";

const LBL = 290;

export function TimelineView() {
  const { plan, filters, setModal, tlMode, setTlMode } = usePlanner();
  const wrapRef = useRef<HTMLDivElement>(null);
  const m = plan.meta, t = todayISO();
  const rows = filterTasks(plan, filters);

  let a: string, b: string;
  if (tlMode === "season" && m.kickoff && m.firstEvent) {
    a = addDays(m.kickoff, -7);
    b = addDays(m.firstEvent, 7);
  } else {
    const ds = [
      ...plan.tasks.flatMap((x) => [x.start, x.due, ...x.milestones.map((ms) => ms.date)]),
      ...plan.workstreams.flatMap((w) => [w.start, w.due]),
      m.kickoff, m.firstEvent, t,
    ].filter(Boolean).sort();
    a = addDays(ds[0], -3);
    b = addDays(ds[ds.length - 1], 7);
  }
  const days = daysBetween(a, b) + 1;
  const DW = tlMode === "season" ? 24 : 10;
  const W = days * DW;
  const x = (iso: string) => daysBetween(a, iso) * DW;

  // Week ticks line up with kickoff when there is one.
  const anchor = m.kickoff || a;
  let first = addDays(anchor, -Math.ceil(daysBetween(a, anchor) / 7) * 7);
  if (first < a) first = addDays(first, 7);
  const ticks = [];
  for (let d = first; d <= b; d = addDays(d, 7)) {
    const wk = m.kickoff ? Math.floor(daysBetween(m.kickoff, d) / 7) + 1 : null;
    const inBuild = wk !== null && wk >= 1 && (!m.firstEvent || d <= m.firstEvent);
    ticks.push(
      <div key={d} className="wk" style={{ left: x(d), width: 7 * DW }}>
        {inBuild ? <b>Week {wk}</b> : <b style={{ color: "var(--dim)" }}>{wk !== null && wk < 1 ? "Pre-season" : " "}</b>}
        {fmtDate(d)}
      </div>
    );
  }
  const gridBg: React.CSSProperties = {
    width: W,
    backgroundImage: `repeating-linear-gradient(90deg, rgba(39,65,140,.35) 0 1px, transparent 1px ${7 * DW}px)`,
    backgroundPosition: `${x(first)}px 0`,
  };

  const bar = (tk: PlanTask) => {
    const s = tk.start || tk.due, e = tk.due || tk.start;
    if (!s) return <span className="tl-note" style={{ left: 8 }}>no dates</span>;
    if (e < a) return <span className="tl-note" style={{ left: 8 }}>◀ {fmtDate(e)}</span>;
    if (s > b) return <span className="tl-note" style={{ right: 8 }}>{fmtDate(s)} ▶</span>;
    const L = Math.max(0, x(s)), R = Math.min(W, x(e) + DW);
    const late = isOverdue(tk);
    return (
      <button type="button" className="tl-bar"
        title={`${tk.title} · ${fmtDate(tk.start)} → ${fmtDate(tk.due)} · ${STATUS_BY_KEY[tk.status].label}${late ? " · OVERDUE" : ""}`}
        style={{ left: L, width: Math.max(R - L, DW), ...vars({ "--sc": late ? "#ff4d6d" : STATUS_BY_KEY[tk.status].c }) }}
        onClick={() => setModal({ kind: "task", id: tk.id })}>
        <div className="pf" style={{ width: `${progressOf(tk)}%` }} />
        <span>{R - L > 90 ? tk.title : ""}</span>
      </button>
    );
  };

  // Sit on the task's own row, on top of its bar; each opens the task it belongs to.
  const milestones = (tk: PlanTask) =>
    tk.milestones.filter((ms) => ms.date >= a && ms.date <= b).map((ms) => {
      const past = ms.date < t;
      return (
        <button key={ms.id} type="button" className={`tl-ms ${past ? "past" : ""}`}
          title={`⚑ ${ms.name} · ${fmtLong(ms.date)} · ${tk.title}`} aria-label={`Milestone ${ms.name}, ${fmtLong(ms.date)}`}
          style={{ left: x(ms.date) + DW / 2 }}
          onClick={() => setModal({ kind: "task", id: tk.id })}>⚑</button>
      );
    });

  const anyFilter = !!(filters.q || filters.st || filters.status || filters.pri || filters.overdue);
  const groups = [
    ...plan.workstreams.map((w) => ({ w, ts: rows.filter((r) => r.workstream === w.id) })),
    { w: { id: "", name: "Unassigned", color: "#5d6c9c", start: "", due: "" }, ts: rows.filter((r) => !wsById(plan, r.workstream)) },
  ].filter((g) => g.ts.length || (g.w.id && !anyFilter && (!filters.ws || filters.ws === g.w.id)));

  const line = (iso: string, cls: string, label: string) =>
    iso && iso >= a && iso <= b ? (
      <div key={cls} className={`tl-line ${cls}`} style={{ left: LBL + x(iso) + DW / 2 }}><span>{label}</span></div>
    ) : null;

  // Open scrolled so that today is in view, once per mode.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const today = wrap?.querySelector<HTMLElement>(".tl-line.today");
    if (wrap && today) wrap.scrollLeft = Math.max(0, parseFloat(today.style.left) - LBL - 220);
  }, [tlMode]);

  return (
    <>
      <div className="view-head">
        <div><h2>Timeline</h2><div className="sub">Tasks grouped by workstream. ◆ marks a workstream due date, ⚑ a task milestone. Click a bar to edit.</div></div>
        <div className="actions">
          <div className="seg">
            <button type="button" className={tlMode === "season" ? "on" : ""} onClick={() => setTlMode("season")}>Build season</button>
            <button type="button" className={tlMode === "all" ? "on" : ""} onClick={() => setTlMode("all")}>Full plan</button>
          </div>
          <button type="button" className="pbtn gold" onClick={() => setModal({ kind: "task", id: null })}>＋ New task</button>
        </div>
      </div>
      <FilterBar count={`${rows.length} of ${plan.tasks.length} tasks`} />
      <div style={{ marginBottom: 10 }}>
        <StatusLegend extra={<>
          <span style={vars({ "--sc": "#ff4d6d" })}><i />Overdue</span>
          <span className="ms-legend"><b aria-hidden>⚑</b>Milestone</span>
          <span><i style={{ background: "var(--gold)" }} />Today</span>
          <span><i style={{ background: "var(--cyan)" }} />Kickoff</span>
          <span><i style={{ background: "#ff4d6d" }} />{m.firstEventName || "First event"}</span>
        </>} />
      </div>
      <div className="tl-wrap" ref={wrapRef}>
        <div className="tl" style={{ width: LBL + W }}>
          <div className="tl-row tl-head">
            <div className="tl-label">Workstream / task</div>
            <div className="tl-track" style={{ width: W, height: 38 }}>{ticks}</div>
          </div>
          {groups.length ? groups.map(({ w, ts }) => {
            const marks = [];
            if (w.id && w.start && w.due && w.due >= a && w.start <= b) {
              const L = Math.max(0, x(w.start)), R = Math.min(W, x(w.due) + DW);
              marks.push(<div key="bar" className="tl-ws-bar" style={{ left: L, width: Math.max(R - L, 4), ...vars({ "--wc": w.color }) }} />);
            }
            if (w.id && w.due && w.due >= a && w.due <= b) {
              marks.push(<div key="due" className="tl-diamond" title={`${w.name} due ${fmtDate(w.due)}`} style={{ left: x(w.due) + DW / 2, ...vars({ "--wc": w.color }) }} />);
            }
            return (
              <div key={w.id || "unassigned"}>
                <div className="tl-row tl-group">
                  <div className="tl-label" {...(w.id ? clickable(() => setModal({ kind: "ws", id: w.id })) : {})}>
                    <span className="chip" style={vars({ "--cc": w.color })}>{w.name}</span>
                    <span className="sub" style={{ fontWeight: 500 }}>{ts.length} tasks{w.due ? ` · due ${fmtDate(w.due)}` : ""}</span>
                  </div>
                  <div className="tl-track" style={gridBg}>{marks}</div>
                </div>
                {[...ts].sort((p, q) => (p.start || p.due || "9").localeCompare(q.start || q.due || "9")).map((tk) => (
                  <div key={tk.id} className="tl-row">
                    <div className="tl-label" {...clickable(() => setModal({ kind: "task", id: tk.id }))}>
                      <StDots ids={tk.subteams} /><span className={`lt ${isOverdue(tk) ? "late" : ""}`}>{tk.title}</span><DepTag task={tk} />
                    </div>
                    <div className="tl-track" style={gridBg}>{bar(tk)}{milestones(tk)}</div>
                  </div>
                ))}
              </div>
            );
          }) : <div className="empty">No tasks match these filters.</div>}
          {line(m.kickoff, "kick", "Kickoff")}
          {line(m.firstEvent, "event", m.firstEventName || "First event")}
          {line(t, "today", "Today")}
        </div>
      </div>
    </>
  );
}
