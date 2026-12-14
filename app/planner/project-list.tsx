"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import type { PlannerProjectSummary } from "@/lib/planner";
import { MAX_PROJECT_NAME } from "@/lib/planner-types";

import {
  createPlannerProject,
  deletePlannerProject,
  duplicatePlannerProject,
  importPlannerProject,
  renamePlannerProject,
} from "./actions";
import { PlannerLogo } from "./planner-logo";

export function ProjectList({ projects }: { projects: PlannerProjectSummary[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<"blank" | "example">("blank");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  function run<T extends { ok: boolean; error?: string }>(work: () => Promise<T>, then?: (r: T) => void) {
    setError("");
    startTransition(async () => {
      try {
        const r = await work();
        if (!r.ok) setError(r.error || "Something went wrong.");
        else then?.(r);
      } catch {
        setError("The server could not be reached. Try again.");
      }
    });
  }

  const open = (r: { ok: boolean; id?: string }) => { if (r.id) router.push(`/planner/${r.id}`); };

  function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Give the project a name.");
    run(() => createPlannerProject(name, template), open);
  }

  async function importFile(file: File) {
    const json = await file.text();
    run(() => importPlannerProject(name || file.name.replace(/\.json$/i, ""), json), open);
  }

  function rename(p: PlannerProjectSummary) {
    const next = window.prompt("Rename project", p.name);
    if (next === null || next.trim() === p.name) return;
    run(() => renamePlannerProject(p.id, next), () => router.refresh());
  }

  function remove(p: PlannerProjectSummary) {
    if (!window.confirm(`Delete “${p.name}”? This removes the project and everything in it, and can't be undone.`)) return;
    run(() => deletePlannerProject(p.id), () => router.refresh());
  }

  return (
    <div className="planner-app">
      <header className="top">
        <div className="brand">
          <PlannerLogo />
          <div>
            <div className="team">PLANNER</div>
            <div className="teamname">Projects, workstreams, tasks &amp; decisions</div>
          </div>
        </div>
      </header>

      <div className="pmain">
        <div className="view-head">
          <div>
            <h2>Your projects</h2>
            <div className="sub">Every change is saved automatically. Only you can see the projects you create here.</div>
          </div>
        </div>

        <form className="card glow" onSubmit={create} style={{ marginBottom: 22 }}>
          <div className="card-title"><h3>New project</h3></div>
          <div className="new-row">
            <input
              className="inp"
              placeholder="Project name, e.g. 2027 Build Season"
              value={name}
              maxLength={MAX_PROJECT_NAME}
              onChange={(e) => setName(e.target.value)}
              aria-label="Project name"
            />
            <select className="inp" value={template} onChange={(e) => setTemplate(e.target.value as "blank" | "example")} aria-label="Start from" style={{ flex: "none" }}>
              <option value="blank">Start blank</option>
              <option value="example">Start from the example build season</option>
            </select>
            <button className="pbtn gold" type="submit" disabled={pending}>＋ Create</button>
            <button className="pbtn" type="button" disabled={pending} onClick={() => fileRef.current?.click()} title="Create a project from a planner .json file">
              Import .json…
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void importFile(f);
              }}
            />
          </div>
          {error ? <p className="late" style={{ margin: "12px 0 0" }} role="alert">{error}</p> : null}
        </form>

        {projects.length === 0 ? (
          <div className="card empty">No projects yet. Create one above, or import a plan you exported earlier.</div>
        ) : (
          <div className="proj-grid">
            {projects.map((p) => {
              const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
              return (
                <div key={p.id} className="card proj-card">
                  <Link className="name" href={`/planner/${p.id}`}>{p.name}</Link>
                  <div className="meta" style={{ margin: 0 }}>
                    <span><b>{p.taskCount}</b> tasks</span>
                    <span><b>{p.doneCount}</b> done</span>
                    <span>Updated <b>{new Date(p.updatedAt).toLocaleString()}</b></span>
                  </div>
                  <div className="bar"><div style={{ width: `${pct}%` }} /></div>
                  <div className="acts">
                    <Link className="pbtn sm gold" href={`/planner/${p.id}`}>Open</Link>
                    <button className="pbtn sm" type="button" disabled={pending} onClick={() => rename(p)}>Rename</button>
                    <button className="pbtn sm" type="button" disabled={pending} onClick={() => run(() => duplicatePlannerProject(p.id), () => router.refresh())}>Duplicate</button>
                    <button className="pbtn sm danger" type="button" disabled={pending} onClick={() => remove(p)}>Delete</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
