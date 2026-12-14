"use server";

import { isValidObjectId } from "mongoose";

import { connectDB } from "@/lib/db";
import { PlannerProject } from "@/lib/models";
import { getPlannerViewer, planCounts } from "@/lib/planner";
import {
  MAX_PLAN_BYTES,
  MAX_PROJECT_NAME,
  blankPlan,
  examplePlan,
  normalizePlan,
  type Plan,
} from "@/lib/planner-types";

/**
 * Everything the Planner writes.
 *
 * Every action asks who is calling and only ever touches projects that person
 * owns — a server action is a public POST endpoint, whatever the page that
 * calls it shows. Failures come back as values rather than thrown errors,
 * because production builds replace a thrown message with a generic one.
 */

type Fail = { ok: false; error: string };
type Ok<T> = { ok: true } & T;

const MAX_PROJECTS_PER_OWNER = 500;

async function viewer(): Promise<{ userId: string } | Fail> {
  const v = await getPlannerViewer();
  if (v === "signed-out") return { ok: false, error: "Your session has ended. Sign in again to keep working." };
  if (v === "denied") return { ok: false, error: "You don't have access to the Planner." };
  return v;
}

function cleanName(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_PROJECT_NAME);
}

function checkSize(plan: Plan): Fail | null {
  const bytes = Buffer.byteLength(JSON.stringify(plan));
  return bytes > MAX_PLAN_BYTES
    ? { ok: false, error: `This project is too large to save (${Math.round(bytes / 1000)} KB; the limit is ${MAX_PLAN_BYTES / 1000} KB).` }
    : null;
}

async function insert(userId: string, name: string, plan: Plan): Promise<Ok<{ id: string }> | Fail> {
  const tooBig = checkSize(plan);
  if (tooBig) return tooBig;
  await connectDB();
  if ((await PlannerProject.countDocuments({ owner: userId })) >= MAX_PROJECTS_PER_OWNER) {
    return { ok: false, error: `You already have ${MAX_PROJECTS_PER_OWNER} projects. Delete some before adding more.` };
  }
  const doc = await PlannerProject.create({ owner: userId, name, plan, revision: 0, ...planCounts(plan) });
  return { ok: true, id: String(doc._id) };
}

export async function createPlannerProject(
  name: string,
  template: "blank" | "example"
): Promise<Ok<{ id: string }> | Fail> {
  const v = await viewer();
  if ("ok" in v) return v;
  const clean = cleanName(name);
  if (!clean) return { ok: false, error: "Give the project a name." };
  return insert(v.userId, clean, template === "example" ? examplePlan() : blankPlan());
}

/** A plan exported from the Planner, or saved by the stand-alone planner page. */
export async function importPlannerProject(name: string, json: string): Promise<Ok<{ id: string }> | Fail> {
  const v = await viewer();
  if ("ok" in v) return v;
  if (typeof json !== "string" || json.length > MAX_PLAN_BYTES * 2) {
    return { ok: false, error: "That file is too large to import." };
  }
  let plan: Plan;
  try {
    plan = normalizePlan(JSON.parse(json));
  } catch (e) {
    return { ok: false, error: e instanceof SyntaxError ? "That file isn't valid JSON." : (e as Error).message };
  }
  const clean = cleanName(name) || cleanName([plan.meta.teamName, plan.meta.season].filter(Boolean).join(" · ")) || "Imported project";
  return insert(v.userId, clean, plan);
}

export type SaveResult =
  | Ok<{ revision: number; updatedAt: string }>
  | (Fail & { conflict?: boolean });

/**
 * Write the whole plan.
 *
 * `baseRevision` is the revision the editor last loaded or saved. When the
 * stored one has moved on — the project was saved from another tab — nothing is
 * written and the editor is told so. Passing `null` overwrites regardless; the
 * editor only does that when the person has chosen to.
 */
export async function savePlannerProject(
  id: string,
  rawPlan: unknown,
  baseRevision: number | null
): Promise<SaveResult> {
  const v = await viewer();
  if ("ok" in v) return v;
  if (!isValidObjectId(id)) return { ok: false, error: "That project no longer exists." };

  let plan: Plan;
  try {
    plan = normalizePlan(rawPlan);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const tooBig = checkSize(plan);
  if (tooBig) return tooBig;

  await connectDB();
  const filter: Record<string, unknown> = { _id: id, owner: v.userId };
  if (baseRevision !== null) filter.revision = Number(baseRevision) || 0;

  const doc = await PlannerProject.findOneAndUpdate(
    filter,
    { $set: { plan, ...planCounts(plan) }, $inc: { revision: 1 } },
    { returnDocument: "after", projection: { revision: 1, updatedAt: 1 } }
  ).lean<any>();

  if (doc) return { ok: true, revision: Number(doc.revision), updatedAt: new Date(doc.updatedAt).toISOString() };
  if (await PlannerProject.exists({ _id: id, owner: v.userId })) {
    return {
      ok: false,
      conflict: true,
      error: "This project was changed in another window or tab since you opened it.",
    };
  }
  return { ok: false, error: "That project no longer exists." };
}

export async function renamePlannerProject(id: string, name: string): Promise<Ok<{ name: string }> | Fail> {
  const v = await viewer();
  if ("ok" in v) return v;
  const clean = cleanName(name);
  if (!clean) return { ok: false, error: "Give the project a name." };
  if (!isValidObjectId(id)) return { ok: false, error: "That project no longer exists." };
  await connectDB();
  // The name is not part of the plan, so renaming does not move the revision
  // and cannot make an open editor think its plan was changed elsewhere.
  const res = await PlannerProject.updateOne({ _id: id, owner: v.userId }, { $set: { name: clean } });
  return res.matchedCount ? { ok: true, name: clean } : { ok: false, error: "That project no longer exists." };
}

export async function duplicatePlannerProject(id: string): Promise<Ok<{ id: string }> | Fail> {
  const v = await viewer();
  if ("ok" in v) return v;
  if (!isValidObjectId(id)) return { ok: false, error: "That project no longer exists." };
  await connectDB();
  const doc = await PlannerProject.findOne({ _id: id, owner: v.userId }).lean<any>();
  if (!doc) return { ok: false, error: "That project no longer exists." };
  let plan: Plan;
  try {
    plan = normalizePlan(doc.plan);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  return insert(v.userId, cleanName(`${doc.name} (copy)`), plan);
}

export async function deletePlannerProject(id: string): Promise<Ok<object> | Fail> {
  const v = await viewer();
  if ("ok" in v) return v;
  if (!isValidObjectId(id)) return { ok: false, error: "That project no longer exists." };
  await connectDB();
  await PlannerProject.deleteOne({ _id: id, owner: v.userId });
  return { ok: true };
}
