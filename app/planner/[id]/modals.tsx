"use client";

import { useEffect, useRef, useState } from "react";

import {
  PLAN_PRIORITIES,
  PLAN_STATUSES,
  avg,
  completionBlocker,
  dependentsOf,
  fmtDate,
  isDone,
  isOverdue,
  openDependencies,
  progressOf,
  todayISO,
  uid,
  wouldCreateCycle,
  type PlanDecision,
  type PlanMilestone,
  type PlanPriority,
  type PlanStatus,
  type PlanTask,
  type PlanWorkstream,
} from "@/lib/planner-types";

import { EMPTY_FILTERS, StatusPill, usePlanner, vars, wsById, type ModalState } from "./shared";

/* ------------------------------------------------------------------ shell */

function Modal({ title, head, onClose, onSubmit, footer, children, narrow }: {
  title: string;
  head?: React.ReactNode;
  onClose: () => void;
  onSubmit: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
  narrow?: boolean;
}) {
  const cardRef = useRef<HTMLFormElement>(null);
  // The latest handlers, read by a listener that is attached once — so the
  // dialog does not re-run its open/close effect (and steal focus) on every keystroke.
  const handlers = useRef({ onClose, onSubmit });
  useEffect(() => { handlers.current = { onClose, onSubmit }; });
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    cardRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handlers.current.onClose();
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handlers.current.onSubmit(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, []);

  return (
    <div className="pmodal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form ref={cardRef} className={`pmodal-card ${narrow ? "narrow" : ""}`} role="dialog" aria-modal="true" aria-label={title}
        onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <div className="modal-h">{head}<h3>{title}</h3><button type="button" className="pbtn sm ghost x" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="modal-b">{children}</div>
        <div className="modal-f">{footer}</div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------- decision notes */

export type NoteDraft = { date: string; by: string; text: string };
const emptyNote = (): NoteDraft => ({ date: todayISO(), by: "", text: "" });

/** A note typed into the add row but not yet added — Save keeps it rather than losing it. */
function takeNote(n: NoteDraft): PlanDecision | null {
  const t = n.text.trim();
  return t ? { id: uid("d"), date: n.date, by: n.by.trim(), text: t } : null;
}

function DecisionsEditor({ list, onChange, draft, setDraft }: {
  list: PlanDecision[];
  onChange: (l: PlanDecision[]) => void;
  draft: NoteDraft;
  setDraft: (n: NoteDraft) => void;
}) {
  const add = () => {
    const d = takeNote(draft);
    if (!d) return;
    onChange([...list, d]);
    setDraft({ ...draft, text: "" });
  };

  const sorted = [...list].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  return (
    <div className="fld full">
      <label style={{ color: "var(--gold)" }}>Decision notes</label>
      <div className="dlist">
        {sorted.length ? sorted.map((d) => (
          <div key={d.id} className="item">
            <span className="d">{fmtDate(d.date)}</span>
            <span className="x">{d.text}{d.by ? <span className="by">— {d.by}</span> : null}</span>
            <button type="button" className="picon-btn" title="Delete note" aria-label="Delete note" onClick={() => onChange(list.filter((x) => x.id !== d.id))}>✕</button>
          </div>
        )) : <div className="sub" style={{ marginBottom: 8 }}>No decision notes yet.</div>}
      </div>
      <div className="dec-add">
        <input className="inp" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} aria-label="Decision date" />
        <input className="inp" placeholder="Decided by" value={draft.by} onChange={(e) => setDraft({ ...draft, by: e.target.value })} aria-label="Decided by" />
        <textarea className="inp" rows={2} placeholder="What was decided, and why?" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} aria-label="Decision" />
        <button type="button" className="pbtn" onClick={add}>Add</button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- milestones */

type MilestoneDraft = { name: string; date: string };

/** A milestone typed into the add row but not yet added — Save keeps it, as with notes. */
function takeMilestone(m: MilestoneDraft): PlanMilestone | null {
  const name = m.name.trim();
  return name && m.date ? { id: uid("m"), name, date: m.date } : null;
}
const byDate = (l: PlanMilestone[]) => [...l].sort((a, b) => a.date.localeCompare(b.date));

function MilestonesEditor({ list, onChange, draft, setDraft }: {
  list: PlanMilestone[];
  onChange: (l: PlanMilestone[]) => void;
  draft: MilestoneDraft;
  setDraft: (m: MilestoneDraft) => void;
}) {
  const add = () => {
    const m = takeMilestone(draft);
    if (!m) return;
    onChange(byDate([...list, m]));
    setDraft({ ...draft, name: "" });
  };
  const edit = (mid: string, patch: Partial<PlanMilestone>) => onChange(list.map((m) => (m.id === mid ? { ...m, ...patch } : m)));

  return (
    <div className="fld full">
      <label htmlFor="ms-name" style={{ color: "var(--gold)" }}>Milestones</label>
      <div className="dlist">
        {list.length ? list.map((m) => (
          <div key={m.id} className="item ms">
            <span className="ms-mark" aria-hidden>⚑</span>
            <input className="inp" type="date" value={m.date} aria-label={`Date of ${m.name}`}
              onChange={(e) => { if (e.target.value) edit(m.id, { date: e.target.value }); }} />
            <input className="inp" value={m.name} aria-label="Milestone name" onChange={(e) => edit(m.id, { name: e.target.value })} />
            <button type="button" className="picon-btn" title="Delete milestone" aria-label={`Delete milestone ${m.name}`}
              onClick={() => onChange(list.filter((x) => x.id !== m.id))}>✕</button>
          </div>
        )) : <div className="sub" style={{ marginBottom: 8 }}>No milestones yet.</div>}
      </div>
      <div className="ms-add">
        <input className="inp" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} aria-label="Milestone date" />
        <input id="ms-name" className="inp" placeholder="e.g. Design frozen" value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); add(); } }} />
        <button type="button" className="pbtn" onClick={add} disabled={!draft.name.trim() || !draft.date}>Add</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------- dependencies */

function DependenciesEditor({ task, onChange }: { task: PlanTask; onChange: (ids: string[]) => void }) {
  const { plan, setModal } = usePlanner();
  const [pick, setPick] = useState("");
  const label = (x: PlanTask) => `${wsById(plan, x.workstream)?.name || "—"} › ${x.title}`;
  const deps = task.dependsOn.map((d) => plan.tasks.find((x) => x.id === d)).filter((x): x is PlanTask => !!x);
  // Anything that would close a loop is left out, so a task can always be finished eventually.
  const choices = plan.tasks
    .filter((x) => !task.dependsOn.includes(x.id) && !wouldCreateCycle(plan.tasks, task.id, x.id))
    .sort((a, b) => label(a).localeCompare(label(b)));
  const blocks = dependentsOf(plan.tasks, task.id);
  const add = (depId: string) => { if (depId) onChange([...task.dependsOn, depId]); setPick(""); };

  return (
    <div className="fld full">
      <label htmlFor="m-dep">Depends on</label>
      <div className="dlist">
        {deps.length ? deps.map((d) => (
          <div key={d.id} className="item dep">
            <span className={`dep-mark ${isDone(d) ? "ok" : ""}`} aria-hidden>{isDone(d) ? "✓" : "⛓"}</span>
            <span className="x">{label(d)}</span>
            <StatusPill k={d.status} />
            <button type="button" className="picon-btn" title="Remove dependency" aria-label={`Remove dependency on ${d.title}`}
              onClick={() => onChange(task.dependsOn.filter((x) => x !== d.id))}>✕</button>
          </div>
        )) : <div className="sub" style={{ marginBottom: 8 }}>No dependencies — this task can be finished any time.</div>}
      </div>
      <select id="m-dep" className="inp" value={pick} onChange={(e) => add(e.target.value)} disabled={!choices.length}>
        <option value="">{choices.length ? "＋ Add a task this one waits on…" : "No other tasks to depend on"}</option>
        {choices.map((x) => <option key={x.id} value={x.id}>{label(x)}{isDone(x) ? " ✓" : ""}</option>)}
      </select>
      {blocks.length ? (
        <div className="dep-blocks">
          <span className="sub">Blocks:</span>
          {blocks.map((b) => (
            <button key={b.id} type="button" className="linkish" onClick={() => setModal({ kind: "task", id: b.id })}>{b.title}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ task */

function TaskModal({ id, preset }: { id: string | null; preset?: { ws?: string; st?: string } }) {
  const { plan, commit, setModal, toast, filters } = usePlanner();
  const existing = id ? plan.tasks.find((x) => x.id === id) : null;
  const [t, setT] = useState<PlanTask>(() =>
    existing ? structuredClone(existing) : {
      id: uid("t"), title: "", workstream: preset?.ws || filters.ws || plan.workstreams[0]?.id || "",
      subteams: preset?.st ? [preset.st] : filters.st ? [filters.st] : [],
      assignee: "", start: todayISO(), due: "", status: "not-started", priority: "medium", progress: 0, description: "", decisions: [], dependsOn: [], milestones: [],
    }
  );
  const [note, setNote] = useState<NoteDraft>(emptyNote);
  const [ms, setMs] = useState<MilestoneDraft>(() => ({ name: "", date: existing?.due || todayISO() }));
  const set = (patch: Partial<PlanTask>) => setT((cur) => ({ ...cur, ...patch }));
  const close = () => setModal(null);

  if (id && !existing) return null;
  const openCount = openDependencies(plan.tasks, t).length;

  const save = () => {
    const title = t.title.trim();
    if (!title) { toast("Give the task a name.", true); return; }
    if (t.start && t.due && t.due < t.start) { toast("Due date is before the start date.", true); return; }
    if (t.status === "done" && existing?.status !== "done") {
      const blocked = completionBlocker(plan.tasks, { ...t, title });
      if (blocked) { toast(blocked, true); return; }
    }
    if (ms.name.trim() && !ms.date) { toast("Give the new milestone a date.", true); return; }
    const extra = takeNote(note);
    const extraMs = takeMilestone(ms);
    const milestones = byDate((extraMs ? [...t.milestones, extraMs] : t.milestones).map((m) => ({ ...m, name: m.name.trim() || "Milestone" })));
    const next: PlanTask = {
      ...t, title, assignee: t.assignee.trim(), description: t.description.trim(),
      decisions: extra ? [...t.decisions, extra] : t.decisions, milestones,
    };
    commit((p) => {
      const i = p.tasks.findIndex((x) => x.id === next.id);
      if (i >= 0) p.tasks[i] = next; else p.tasks.push(next);
    });
    close();
    toast(id ? "Task saved" : "Task created");
  };

  return (
    <Modal title={id ? "Edit task" : "New task"} head={null} onClose={close} onSubmit={save}
      footer={<>
        {id ? <>
          <button type="button" className="pbtn danger" onClick={() => {
            const n = dependentsOf(plan.tasks, id).length;
            if (!window.confirm(`Delete this task?${n ? ` ${n} other task${n === 1 ? "" : "s"} depend${n === 1 ? "s" : ""} on it; that dependency will be removed.` : ""}`)) return;
            commit((p) => {
              p.tasks = p.tasks.filter((x) => x.id !== id);
              p.tasks.forEach((x) => { x.dependsOn = x.dependsOn.filter((d) => d !== id); });
            });
            close(); toast("Task deleted");
          }}>Delete</button>
          <button type="button" className="pbtn ghost" onClick={() => {
            const copy: PlanTask = { ...structuredClone(existing!), id: uid("t"), title: `${existing!.title} (copy)`, decisions: [] };
            commit((p) => { p.tasks.push(copy); });
            setModal({ kind: "task", id: copy.id });
          }}>Duplicate</button>
        </> : null}
        <span className="sp" />
        <button type="button" className="pbtn ghost" onClick={close}>Cancel</button>
        <button type="submit" className="pbtn gold">{id ? "Save changes" : "Create task"}</button>
      </>}>
      {id ? <div className="fld full"><StatusPill k={existing!.status} /></div> : null}
      <div className="fld full"><label htmlFor="m-title">Task</label>
        <input id="m-title" data-autofocus className="inp" value={t.title} placeholder="e.g. Prototype intake" onChange={(e) => set({ title: e.target.value })} /></div>
      <div className="fld"><label htmlFor="m-ws">Workstream</label>
        <select id="m-ws" className="inp" value={t.workstream} onChange={(e) => set({ workstream: e.target.value })}>
          <option value="">— Unassigned —</option>
          {plan.workstreams.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select></div>
      <div className="fld"><label htmlFor="m-as">Assigned to</label>
        <input id="m-as" className="inp" value={t.assignee} placeholder="Person, lead or group" onChange={(e) => set({ assignee: e.target.value })} /></div>
      <div className="fld full"><label>Sub-teams</label>
        <div className="check-chips">
          {plan.subteams.map((s) => (
            <label key={s.id} style={vars({ "--cc": s.color })}>
              <input type="checkbox" checked={t.subteams.includes(s.id)}
                onChange={(e) => set({ subteams: e.target.checked ? [...t.subteams, s.id] : t.subteams.filter((x) => x !== s.id) })} />
              <i />{s.name}
            </label>
          ))}
        </div></div>
      <div className="fld"><label htmlFor="m-start">Start date</label>
        <input id="m-start" className="inp" type="date" value={t.start} onChange={(e) => set({ start: e.target.value })} /></div>
      <div className="fld"><label htmlFor="m-due">Due date</label>
        <input id="m-due" className="inp" type="date" value={t.due} onChange={(e) => set({ due: e.target.value })} /></div>
      <div className="fld"><label htmlFor="m-status">Status</label>
        <select id="m-status" className="inp" value={t.status}
          onChange={(e) => { const s = e.target.value as PlanStatus; set(s === "done" ? { status: s, progress: 100 } : { status: s }); }}>
          {PLAN_STATUSES.map((s) => (
            <option key={s.k} value={s.k} disabled={s.k === "done" && t.status !== "done" && openCount > 0}>
              {s.label}{s.k === "done" && t.status !== "done" && openCount > 0 ? ` (waiting on ${openCount})` : ""}
            </option>
          ))}
        </select></div>
      <div className="fld"><label htmlFor="m-pri">Priority</label>
        <select id="m-pri" className="inp" value={t.priority} onChange={(e) => set({ priority: e.target.value as PlanPriority })}>
          {PLAN_PRIORITIES.map((p) => <option key={p.k} value={p.k}>{p.label}</option>)}
        </select></div>
      <div className="fld full"><label htmlFor="m-prog">Progress</label>
        <div className="range-row">
          <input id="m-prog" type="range" min={0} max={100} step={5} value={progressOf(t)} onChange={(e) => set({ progress: +e.target.value })} disabled={isDone(t)} />
          <output>{progressOf(t)}%</output>
        </div></div>
      <div className="fld full"><label htmlFor="m-desc">Details</label>
        <textarea id="m-desc" className="inp" rows={3} placeholder="Scope, acceptance criteria, links…" value={t.description} onChange={(e) => set({ description: e.target.value })} /></div>
      <MilestonesEditor list={t.milestones} onChange={(milestones) => set({ milestones })} draft={ms} setDraft={setMs} />
      <DependenciesEditor task={t} onChange={(dependsOn) => set({ dependsOn })} />
      <DecisionsEditor list={t.decisions} onChange={(decisions) => set({ decisions })} draft={note} setDraft={setNote} />
    </Modal>
  );
}

/* ------------------------------------------------------------ workstream */

function WsModal({ id }: { id: string | null }) {
  const { plan, commit, setModal, toast, setFilters, go } = usePlanner();
  const existing = id ? wsById(plan, id) : null;
  const [w, setW] = useState<PlanWorkstream>(() =>
    existing ? structuredClone(existing)
      : { id: uid("ws"), name: "", color: "#2f7bff", owner: "", start: "", due: "", status: "not-started", description: "", decisions: [] }
  );
  const [note, setNote] = useState<NoteDraft>(emptyNote);
  const set = (patch: Partial<PlanWorkstream>) => setW((cur) => ({ ...cur, ...patch }));
  const close = () => setModal(null);

  if (id && !existing) return null;
  const ts = id ? plan.tasks.filter((x) => x.workstream === id) : [];
  const stats = { n: ts.length, done: ts.filter(isDone).length, late: ts.filter(isOverdue).length, pct: Math.round(avg(ts.map(progressOf))) };

  const save = () => {
    const name = w.name.trim();
    if (!name) { toast("Give the workstream a name.", true); return; }
    if (w.start && w.due && w.due < w.start) { toast("Due date is before the start date.", true); return; }
    const extra = takeNote(note);
    const next: PlanWorkstream = { ...w, name, owner: w.owner.trim(), description: w.description.trim(), decisions: extra ? [...w.decisions, extra] : w.decisions };
    commit((p) => {
      const i = p.workstreams.findIndex((x) => x.id === next.id);
      if (i >= 0) p.workstreams[i] = next; else p.workstreams.push(next);
    });
    close();
    toast("Workstream saved");
  };

  return (
    <Modal title={id ? existing!.name : "New workstream"} head={<span className="chip" style={vars({ "--cc": w.color })}>Workstream</span>}
      onClose={close} onSubmit={save}
      footer={<>
        {id ? (
          <button type="button" className="pbtn danger" onClick={() => {
            if (!window.confirm(`Delete workstream “${existing!.name}”?${stats.n ? ` Its ${stats.n} tasks will become unassigned.` : ""}`)) return;
            commit((p) => {
              p.tasks.forEach((t) => { if (t.workstream === id) t.workstream = ""; });
              p.workstreams = p.workstreams.filter((x) => x.id !== id);
            });
            close(); toast("Workstream deleted");
          }}>Delete</button>
        ) : null}
        <span className="sp" />
        <button type="button" className="pbtn ghost" onClick={close}>Cancel</button>
        <button type="submit" className="pbtn gold">{id ? "Save changes" : "Create workstream"}</button>
      </>}>
      <div className="fld"><label htmlFor="w-name">Name</label>
        <input id="w-name" data-autofocus className="inp" value={w.name} placeholder="e.g. Robot" onChange={(e) => set({ name: e.target.value })} /></div>
      <div className="fld"><label htmlFor="w-color">Color</label>
        <input id="w-color" type="color" value={w.color} onChange={(e) => set({ color: e.target.value })} /></div>
      <div className="fld"><label htmlFor="w-owner">Owner</label>
        <input id="w-owner" className="inp" value={w.owner} placeholder="Lead / mentor" onChange={(e) => set({ owner: e.target.value })} /></div>
      <div className="fld"><label htmlFor="w-status">Status</label>
        <select id="w-status" className="inp" value={w.status} onChange={(e) => set({ status: e.target.value as PlanStatus })}>
          {PLAN_STATUSES.map((s) => <option key={s.k} value={s.k}>{s.label}</option>)}
        </select></div>
      <div className="fld"><label htmlFor="w-start">Start date</label>
        <input id="w-start" className="inp" type="date" value={w.start} onChange={(e) => set({ start: e.target.value })} /></div>
      <div className="fld"><label htmlFor="w-due">Due date</label>
        <input id="w-due" className="inp" type="date" value={w.due} onChange={(e) => set({ due: e.target.value })} /></div>
      <div className="fld full"><label htmlFor="w-desc">Scope</label>
        <textarea id="w-desc" className="inp" rows={3} value={w.description} onChange={(e) => set({ description: e.target.value })} /></div>
      {id ? (
        <div className="fld full"><label>Tasks</label>
          <div className="meta" style={{ margin: 0 }}>
            <span><b>{stats.n}</b> tasks</span><span><b>{stats.done}</b> done</span><span><b>{stats.pct}%</b> complete</span>
            {stats.late ? <span className="late">{stats.late} overdue</span> : null}
            <button type="button" className="linkish" style={{ color: "#9fc3ff", margin: 0, fontSize: 12 }}
              onClick={() => { setFilters({ ...EMPTY_FILTERS, ws: id }); close(); go("tasks"); }}>open task list →</button>
          </div></div>
      ) : null}
      <DecisionsEditor list={w.decisions} onChange={(decisions) => set({ decisions })} draft={note} setDraft={setNote} />
    </Modal>
  );
}

/* -------------------------------------------------------------- decision */

function findOwner(plan: { workstreams: PlanWorkstream[]; tasks: PlanTask[] }, key: string) {
  const [type, id] = key.split(":");
  return type === "ws" ? plan.workstreams.find((w) => w.id === id) : plan.tasks.find((t) => t.id === id);
}

function DecisionModal({ src, decId }: { src: string; decId?: string }) {
  const { plan, commit, setModal, toast } = usePlanner();
  const original = decId ? findOwner(plan, src)?.decisions.find((d) => d.id === decId) : undefined;
  const [target, setTarget] = useState(src);
  const [date, setDate] = useState(original?.date ?? todayISO());
  const [by, setBy] = useState(original?.by ?? "");
  const [text, setText] = useState(original?.text ?? "");
  const close = () => setModal(null);

  const save = () => {
    const body = text.trim();
    if (!body) { toast("Write the decision first.", true); return; }
    if (!findOwner(plan, target)) { toast("Choose what the decision applies to.", true); return; }
    const entry: PlanDecision = { id: decId || uid("d"), date, by: by.trim(), text: body };
    commit((p) => {
      if (decId) { const old = findOwner(p, src); if (old) old.decisions = old.decisions.filter((x) => x.id !== decId); }
      findOwner(p, target)?.decisions.push(entry);
    });
    close();
    toast("Decision logged");
  };

  return (
    <Modal title={decId ? "Edit decision" : "Log a decision"} onClose={close} onSubmit={save}
      footer={<>
        {decId ? (
          <button type="button" className="pbtn danger" onClick={() => {
            if (!window.confirm("Delete this decision note?")) return;
            commit((p) => { const o = findOwner(p, src); if (o) o.decisions = o.decisions.filter((d) => d.id !== decId); });
            close();
          }}>Delete</button>
        ) : null}
        <span className="sp" />
        <button type="button" className="pbtn ghost" onClick={close}>Cancel</button>
        <button type="submit" className="pbtn gold">Save decision</button>
      </>}>
      <div className="fld full"><label htmlFor="d-target">Applies to</label>
        <select id="d-target" className="inp" value={target} onChange={(e) => setTarget(e.target.value)}>
          {plan.workstreams.map((w) => <option key={w.id} value={`ws:${w.id}`}>Workstream · {w.name}</option>)}
          {plan.tasks.length ? (
            <optgroup label="Tasks">
              {plan.tasks.map((t) => <option key={t.id} value={`task:${t.id}`}>{(wsById(plan, t.workstream)?.name || "—") + " › " + t.title}</option>)}
            </optgroup>
          ) : null}
        </select></div>
      <div className="fld"><label htmlFor="d-date">Date</label>
        <input id="d-date" className="inp" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <div className="fld"><label htmlFor="d-by">Decided by</label>
        <input id="d-by" className="inp" value={by} placeholder="Captains, mentors, sub-team…" onChange={(e) => setBy(e.target.value)} /></div>
      <div className="fld full"><label htmlFor="d-text">Decision &amp; rationale</label>
        <textarea id="d-text" data-autofocus className="inp" rows={5} value={text}
          placeholder="What did we decide, what alternatives did we consider, and why?" onChange={(e) => setText(e.target.value)} /></div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ host */

export function ModalHost({ modal }: { modal: ModalState }) {
  if (!modal) return null;
  // Keyed so opening a different record starts from that record, not the last one's draft.
  if (modal.kind === "task") return <TaskModal key={`t:${modal.id}`} id={modal.id} preset={modal.preset} />;
  if (modal.kind === "ws") return <WsModal key={`w:${modal.id}`} id={modal.id} />;
  return <DecisionModal key={`d:${modal.src}:${modal.decId}`} src={modal.src} decId={modal.decId} />;
}
