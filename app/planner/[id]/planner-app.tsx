"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { daysBetween, relDays, todayISO, type Plan } from "@/lib/planner-types";

import { renamePlannerProject, savePlannerProject } from "../actions";
import { PlannerLogo } from "../planner-logo";
import { ModalHost } from "./modals";
import {
  Ctx,
  EMPTY_FILTERS,
  VIEWS,
  allDecisions,
  type Filters,
  type ModalState,
  type PlannerCtx,
  type SortKey,
  type View,
} from "./shared";
import { TimelineView } from "./timeline";
import { BoardView, Dashboard, DecisionsView, SettingsView, TasksView, WorkstreamsView } from "./views";

type SaveState = "saved" | "pending" | "saving" | "error" | "conflict";

const VIEW_KEY = "planner.view";
const SAVE_DELAY = 800;
const RETRY_DELAY = 5000;

const noopSubscribe = () => () => {};

export function PlannerApp({ project }: {
  project: { id: string; name: string; revision: number; updatedAt: string; plan: Plan };
}) {
  // Rendered only in the browser: almost everything here is relative to
  // "today", and the server's today (and time zone) is not the reader's.
  const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!ready) return <div className="planner-app"><div className="pmain"><div className="empty">Loading planner…</div></div></div>;
  return <PlannerEditor project={project} />;
}

function PlannerEditor({ project }: {
  project: { id: string; name: string; revision: number; updatedAt: string; plan: Plan };
}) {
  const router = useRouter();
  const [plan, setPlan] = useState(project.plan);
  const [projectName, setProjectName] = useState(project.name);
  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v && VIEWS.some(([k]) => k === v)) return v as View;
    } catch { /* storage unavailable */ }
    return "dashboard";
  });
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [sortBy, setSortBy] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "due", dir: 1 });
  const [tlMode, setTlMode] = useState<"season" | "all">("season");
  const [decFilter, setDecFilter] = useState({ ws: "", q: "" });
  const [modal, setModal] = useState<ModalState>(null);
  const [toasts, setToasts] = useState<{ id: number; msg: string; err: boolean }[]>([]);

  /* ------------------------------------------------------------ autosave */

  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState("");
  const [savedAt, setSavedAt] = useState(project.updatedAt);
  const planRef = useRef(plan);
  const revision = useRef(project.revision);
  const unsaved = useRef(false);
  const conflict = useRef(false);
  const inflight = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The retry timer calls back into `flush` through this, since a callback
  // cannot name itself while it is being declared.
  const flushRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  const toast = useCallback((msg: string, err = false) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, err }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  /**
   * Write the current plan, if there is anything unsaved.
   *
   * One save at a time: an edit made while a save is in flight marks the plan
   * unsaved again, and the next save goes out when the current one returns.
   * `force` overwrites even if the project moved on elsewhere — only when the
   * person has said so.
   */
  const flush = useCallback(async (force = false): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    while (inflight.current) await inflight.current;
    if (!unsaved.current || (conflict.current && !force)) return;

    unsaved.current = false;
    setSaveState("saving");
    const snapshot = planRef.current;
    const schedule = (ms: number) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flushRef.current(), ms);
    };

    const run = (async () => {
      try {
        const r = await savePlannerProject(project.id, snapshot, force ? null : revision.current);
        if (r.ok) {
          revision.current = r.revision;
          conflict.current = false;
          setSavedAt(r.updatedAt);
          setSaveError("");
          if (unsaved.current) { setSaveState("pending"); schedule(SAVE_DELAY); }
          else setSaveState("saved");
        } else {
          unsaved.current = true;
          setSaveError(r.error);
          if ("conflict" in r && r.conflict) { conflict.current = true; setSaveState("conflict"); }
          else setSaveState("error");
        }
      } catch {
        // Offline or the server restarted: keep the edits and try again shortly.
        unsaved.current = true;
        setSaveError("Couldn't reach the server — retrying…");
        setSaveState("error");
        schedule(RETRY_DELAY);
      } finally {
        inflight.current = null;
      }
    })();
    inflight.current = run;
    await run;
  }, [project.id]);
  useEffect(() => { flushRef.current = flush; }, [flush]);

  const commit = useCallback((fn: (draft: Plan) => void) => {
    const next = structuredClone(planRef.current);
    fn(next);
    planRef.current = next;
    setPlan(next);
    unsaved.current = true;
    if (conflict.current) return; // nothing more is sent until the conflict is resolved
    setSaveState((s) => (s === "saving" ? s : "pending"));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY);
  }, [flush]);

  // Leaving with edits not yet written: warn on a full unload, and send what is
  // there when the editor unmounts (a client-side navigation).
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (unsaved.current || inflight.current) { e.preventDefault(); e.returnValue = ""; }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (unsaved.current && !conflict.current) void flush();
    };
  }, [flush]);

  // Ctrl/⌘+S saves now rather than after the pause.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void flush().then(() => { if (!unsaved.current) toast("Saved"); });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [flush, toast]);

  /* ------------------------------------------------------------- actions */

  const go = useCallback((v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ }
    window.scrollTo({ top: 0 });
  }, []);

  const rename = useCallback(async (name: string) => {
    try {
      const r = await renamePlannerProject(project.id, name);
      if (!r.ok) { toast(r.error, true); return false; }
      setProjectName(r.name);
      toast("Project renamed");
      return true;
    } catch {
      toast("Couldn't reach the server.", true);
      return false;
    }
  }, [project.id, toast]);

  const exportJson = useCallback(() => {
    const body = JSON.stringify({ app: "aperture-planner", version: 1, name: projectName, exportedAt: new Date().toISOString(), ...planRef.current }, null, 2);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    a.download = `${projectName.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "planner-project"}-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`Downloaded ${a.download}`);
  }, [projectName, toast]);

  const ctx: PlannerCtx = useMemo(() => ({
    plan, projectName, commit, setModal, go, toast, filters, setFilters, sortBy, setSortBy,
    tlMode, setTlMode, decFilter, setDecFilter, rename, exportJson,
  }), [plan, projectName, commit, go, toast, filters, sortBy, tlMode, decFilter, rename, exportJson]);

  /* -------------------------------------------------------------- chrome */

  const m = plan.meta;
  const t = todayISO();
  const counts: Partial<Record<View, number>> = {
    tasks: plan.tasks.length,
    workstreams: plan.workstreams.length,
    decisions: allDecisions(plan).length,
  };

  let phase: React.ReactNode = null;
  if (m.kickoff && t < m.kickoff) {
    phase = <span className="pill gold"><span className="dot" />Kickoff {relDays(m.kickoff)}</span>;
  } else if (m.kickoff && m.firstEvent && t <= m.firstEvent) {
    phase = <>
      <span className="pill gold"><span className="dot" />Build Week {Math.floor(daysBetween(m.kickoff, t) / 7) + 1}</span>
      <span className="pill">{m.firstEventName || "First event"} {relDays(m.firstEvent)}</span>
    </>;
  } else if (m.kickoff) {
    phase = <span className="pill">Competition season</span>;
  }

  const saveLabel: Record<SaveState, [string, string]> = {
    saved: ["clean", `✓ Saved ${new Date(savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`],
    pending: ["dirty", "● Unsaved changes"],
    saving: ["dirty", "Saving…"],
    error: ["err", `⚠ ${saveError || "Not saved"}`],
    conflict: ["err", "⚠ Changed elsewhere — not saved"],
  };
  const [cls, label] = saveLabel[saveState];
  const teamLine = [m.teamNumber && `Team ${m.teamNumber}`, m.teamName].filter(Boolean).join(" · ");

  let body: React.ReactNode;
  switch (view) {
    case "tasks": body = <TasksView />; break;
    case "board": body = <BoardView />; break;
    case "timeline": body = <TimelineView />; break;
    case "workstreams": body = <WorkstreamsView />; break;
    case "decisions": body = <DecisionsView />; break;
    case "settings": body = <SettingsView />; break;
    default: body = <Dashboard />;
  }

  return (
    <Ctx.Provider value={ctx}>
      <div className="planner-app">
        <header className="top">
          <div className="brand">
            <PlannerLogo />
            <div style={{ minWidth: 0 }}>
              <div className="team">{projectName}</div>
              <div className="teamname">{teamLine ? <><b>{teamLine}</b> · </> : null}Planner</div>
            </div>
          </div>
          <div className="season">
            {m.season ? <span className="pill">{m.season}</span> : null}
            {phase}
          </div>
          <div className="filebar">
            <span className={`filestate ${cls}`} role="status" title={saveError || undefined}>{label}</span>
            {saveState === "error" ? <button type="button" className="pbtn sm" onClick={() => void flush()}>Retry</button> : null}
            <button type="button" className="pbtn sm ghost" onClick={exportJson} title="Download this project as .json">Export</button>
            <button type="button" className="pbtn sm" onClick={async () => { await flush(); router.push("/planner"); }}>← All projects</button>
          </div>
        </header>

        {saveState === "conflict" ? (
          <div className="banner" role="alert">
            <span><b>This project was saved from another window or tab.</b> Your latest changes here have not been saved.</span>
            <span className="sp" />
            <button type="button" className="pbtn sm" onClick={() => { unsaved.current = false; window.location.reload(); }}>Load the other version</button>
            <button type="button" className="pbtn sm danger" onClick={() => {
              if (window.confirm("Replace the saved project with what you see here? The other window's changes will be lost.")) void flush(true);
            }}>Keep mine</button>
          </div>
        ) : null}

        <nav className="tabs" aria-label="Planner views">
          {VIEWS.map(([k, l]) => (
            <button type="button" key={k} className={`tab ${view === k ? "active" : ""}`} aria-current={view === k ? "page" : undefined} onClick={() => go(k)}>
              {l}{counts[k] != null ? <span className="count">{counts[k]}</span> : null}
            </button>
          ))}
        </nav>

        <div className="pmain">
          {body}
          <div className="foot">
            <b>{projectName}</b> — every change is saved to the site automatically. Use <b>Export</b> for a .json copy.
          </div>
        </div>

        <ModalHost modal={modal} />

        <div className="toasts" aria-live="polite">
          {toasts.map((x) => <div key={x.id} className={`toast ${x.err ? "err" : ""}`}>{x.msg}</div>)}
        </div>
      </div>
    </Ctx.Provider>
  );
}
