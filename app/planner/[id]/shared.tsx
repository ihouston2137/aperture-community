"use client";

import { createContext, useContext } from "react";

import {
  PRIORITY_BY_KEY,
  STATUS_BY_KEY,
  daysBetween,
  isDone,
  isOverdue,
  openDependencies,
  todayISO,
  type Plan,
  type PlanPriority,
  type PlanStatus,
  type PlanTask,
} from "@/lib/planner-types";

export const VIEWS = [
  ["dashboard", "Dashboard"],
  ["tasks", "Tasks"],
  ["board", "Board"],
  ["timeline", "Timeline"],
  ["workstreams", "Workstreams"],
  ["decisions", "Decisions"],
  ["settings", "Team & Settings"],
] as const;
export type View = (typeof VIEWS)[number][0];

export type Filters = {
  q: string;
  ws: string;
  st: string;
  status: string;
  pri: string;
  hideDone: boolean;
  overdue: boolean;
};
export const EMPTY_FILTERS: Filters = { q: "", ws: "", st: "", status: "", pri: "", hideDone: false, overdue: false };

export type SortKey = "title" | "ws" | "assignee" | "start" | "due" | "status" | "priority" | "progress";

export type ModalState =
  | { kind: "task"; id: string | null; preset?: { ws?: string; st?: string } }
  | { kind: "ws"; id: string | null }
  | { kind: "dec"; src: string; decId?: string }
  | null;

/** Everything the views need from the editor, so none of it is threaded by hand. */
export type PlannerCtx = {
  plan: Plan;
  projectName: string;
  /** Change the plan. The function edits a copy; the copy becomes the plan and is saved. */
  commit: (fn: (draft: Plan) => void) => void;
  setModal: (m: ModalState) => void;
  go: (v: View) => void;
  toast: (msg: string, err?: boolean) => void;
  filters: Filters;
  setFilters: (f: Filters) => void;
  sortBy: { key: SortKey; dir: 1 | -1 };
  setSortBy: (s: { key: SortKey; dir: 1 | -1 }) => void;
  tlMode: "season" | "all";
  setTlMode: (m: "season" | "all") => void;
  decFilter: { ws: string; q: string };
  setDecFilter: (f: { ws: string; q: string }) => void;
  rename: (name: string) => Promise<boolean>;
  exportJson: () => void;
};

export const Ctx = createContext<PlannerCtx | null>(null);
export function usePlanner(): PlannerCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePlanner outside the planner");
  return c;
}

/* ------------------------------------------------------------- lookups */

export const wsById = (plan: Plan, id: string) => plan.workstreams.find((w) => w.id === id);
export const stById = (plan: Plan, id: string) => plan.subteams.find((s) => s.id === id);

export function allDecisions(plan: Plan) {
  type Row = { id: string; date: string; by: string; text: string; srcType: "ws" | "task"; srcId: string; srcName: string; wsId: string };
  const out: Row[] = [];
  plan.workstreams.forEach((w) => w.decisions.forEach((d) => out.push({ ...d, srcType: "ws", srcId: w.id, srcName: w.name, wsId: w.id })));
  plan.tasks.forEach((t) => t.decisions.forEach((d) => out.push({ ...d, srcType: "task", srcId: t.id, srcName: t.title, wsId: t.workstream })));
  return out.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

export function filterTasks(plan: Plan, f: Filters, useStatus = true) {
  const q = f.q.trim().toLowerCase();
  return plan.tasks.filter((t) => {
    if (f.ws && t.workstream !== f.ws) return false;
    if (f.st && !t.subteams.includes(f.st)) return false;
    if (useStatus && f.status && t.status !== f.status) return false;
    if (f.pri && t.priority !== f.pri) return false;
    if (f.hideDone && isDone(t)) return false;
    if (f.overdue && !isOverdue(t)) return false;
    if (q) {
      const hay = [
        t.title, t.description, t.assignee, wsById(plan, t.workstream)?.name,
        ...t.subteams.map((s) => stById(plan, s)?.name), ...t.decisions.map((d) => d.text),
        ...t.milestones.map((m) => m.name),
      ].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export const dueCls = (t: PlanTask) =>
  isOverdue(t) ? "late" : !isDone(t) && t.due && daysBetween(todayISO(), t.due) <= 3 ? "soon" : "";

/** Custom properties on `style`, which React's CSSProperties type does not know. */
export const vars = (v: Record<string, string>) => v as React.CSSProperties;

/* ------------------------------------------------------------- small bits */

export function StatusPill({ k }: { k: PlanStatus }) {
  const s = STATUS_BY_KEY[k];
  return <span className="status" style={vars({ "--sc": s.c })}>{s.label}</span>;
}

export function PrioTag({ k }: { k: PlanPriority }) {
  const p = PRIORITY_BY_KEY[k];
  return <span className="prio" style={vars({ "--pc": p.c })}>{k === "critical" ? "⚡ " : ""}{p.label}</span>;
}

export function WsChip({ id }: { id: string }) {
  const { plan } = usePlanner();
  const w = wsById(plan, id);
  return w
    ? <span className="chip" style={vars({ "--cc": w.color })}>{w.name}</span>
    : <span className="chip" style={vars({ "--cc": "#5d6c9c" })}>Unassigned</span>;
}

export function StChips({ ids }: { ids: string[] }) {
  const { plan } = usePlanner();
  return (
    <div className="chips">
      {ids.map((id) => {
        const s = stById(plan, id);
        return s ? <span key={id} className="chip" style={vars({ "--cc": s.color })}>{s.name}</span> : null;
      })}
    </div>
  );
}

export function StDots({ ids }: { ids: string[] }) {
  const { plan } = usePlanner();
  return (
    <span className="dots">
      {ids.map((id) => {
        const s = stById(plan, id);
        return s ? <i key={id} title={s.name} style={vars({ "--cc": s.color })} /> : null;
      })}
    </span>
  );
}

export function StatusLegend({ extra }: { extra?: React.ReactNode }) {
  return (
    <div className="legend">
      {Object.values(STATUS_BY_KEY).map((s) => (
        <span key={s.k} style={vars({ "--sc": s.c })}><i />{s.label}</span>
      ))}
      {extra}
    </div>
  );
}

/** "⛓ 2" when a task is waiting on unfinished tasks; nothing once it can be finished. */
export function DepTag({ task }: { task: PlanTask }) {
  const { plan } = usePlanner();
  if (isDone(task)) return null;
  const open = openDependencies(plan.tasks, task);
  if (!open.length) return null;
  const names = open.map((t) => t.title).join(", ");
  return <span className="dep-ico" title={`Waiting on: ${names}`} aria-label={`Waiting on ${open.length} task${open.length === 1 ? "" : "s"}: ${names}`}>⛓{open.length}</span>;
}

/** Opens on Enter and Space too, so the clickable cards and rows work from the keyboard. */
export function clickable(onActivate: () => void) {
  return {
    role: "button",
    tabIndex: 0,
    onClick: onActivate,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate();
      }
    },
  } as const;
}
