import { isValidObjectId } from "mongoose";

import { getUserAccess } from "./access";
import { connectDB } from "./db";
import { PlannerProject } from "./models";
import { normalizePlan, type Plan } from "./planner-types";
import { getSession } from "./session";

/**
 * The Planner at /planner: per-member projects, each one a plan document.
 *
 * Who may open it is the `planner.use` grant — offered both to management roles
 * and to membership levels — and which projects they see is simply the ones
 * they own. Nobody, the Administrator included, reads another person's plans
 * through this page.
 */
export const PLANNER_PERMISSION = "planner.use";

export type PlannerViewer = { userId: string };

/**
 * The signed-in member, if they may use the Planner.
 *
 * `"signed-out"` and `"denied"` are told apart because the pages answer them
 * differently: one is sent to sign in, the other gets a 404 (the same split
 * `/calendar` makes).
 */
export async function getPlannerViewer(): Promise<PlannerViewer | "signed-out" | "denied"> {
  const session = await getSession();
  if (!session) return "signed-out";
  if (session.mustChangePassword) return "denied";
  const { permissions, membershipStatus } = await getUserAccess(session.userId);
  if (membershipStatus !== "active" || !permissions.includes(PLANNER_PERMISSION)) return "denied";
  return { userId: session.userId };
}

export type PlannerProjectSummary = {
  id: string;
  name: string;
  taskCount: number;
  doneCount: number;
  createdAt: string;
  updatedAt: string;
};

export type PlannerProjectFull = PlannerProjectSummary & { revision: number; plan: Plan };

export async function listPlannerProjects(userId: string): Promise<PlannerProjectSummary[]> {
  await connectDB();
  const docs = await PlannerProject.find({ owner: userId })
    .select("name taskCount doneCount createdAt updatedAt")
    .sort({ updatedAt: -1 })
    .lean<any[]>();
  return docs.map(summary);
}

export async function loadPlannerProject(userId: string, id: string): Promise<PlannerProjectFull | null> {
  if (!isValidObjectId(id)) return null;
  await connectDB();
  const doc = await PlannerProject.findOne({ _id: id, owner: userId }).lean<any>();
  if (!doc) return null;
  let plan: Plan;
  try {
    plan = normalizePlan(doc.plan);
  } catch {
    // Never written by the save action, but a hand-edited record should open
    // as an empty plan rather than as a crash.
    plan = normalizePlan({ workstreams: [], tasks: [] });
  }
  return { ...summary(doc), revision: Number(doc.revision) || 0, plan };
}

function summary(doc: any): PlannerProjectSummary {
  return {
    id: String(doc._id),
    name: String(doc.name ?? ""),
    taskCount: Number(doc.taskCount) || 0,
    doneCount: Number(doc.doneCount) || 0,
    createdAt: new Date(doc.createdAt ?? Date.now()).toISOString(),
    updatedAt: new Date(doc.updatedAt ?? Date.now()).toISOString(),
  };
}

/** The counts the project list shows, stored beside the plan on every write. */
export function planCounts(plan: Plan) {
  return { taskCount: plan.tasks.length, doneCount: plan.tasks.filter((t) => t.status === "done").length };
}
