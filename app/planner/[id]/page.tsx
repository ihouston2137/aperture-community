import { notFound, redirect } from "next/navigation";

import { SiteChrome } from "@/components/site-chrome";
import { getPlannerViewer, loadPlannerProject } from "@/lib/planner";

import { PlannerApp } from "./planner-app";

export const metadata = { title: "Planner" };

/** One project, open in the editor. Only its owner can reach it; anybody else gets a 404. */
export default async function PlannerProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await getPlannerViewer();
  if (viewer === "signed-out") redirect(`/login?next=${encodeURIComponent(`/planner/${id}`)}`);
  if (viewer === "denied") notFound();

  const project = await loadPlannerProject(viewer.userId, id);
  if (!project) notFound();

  return (
    <SiteChrome contentStyle={{ background: "#040815", paddingBottom: 0 }}>
      <PlannerApp
        project={{ id: project.id, name: project.name, revision: project.revision, updatedAt: project.updatedAt, plan: project.plan }}
      />
    </SiteChrome>
  );
}
