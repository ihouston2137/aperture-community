import { notFound, redirect } from "next/navigation";

import { SiteChrome } from "@/components/site-chrome";
import { getPlannerViewer, listPlannerProjects } from "@/lib/planner";

import { ProjectList } from "./project-list";

export const metadata = { title: "Planner" };

/**
 * The Planner's front door: the signed-in member's own projects.
 *
 * Not in any site menu yet — it is reached by its address. Signed out goes to
 * the sign-in form and back; signed in without `planner.use` is a 404, the
 * same split `/calendar` makes.
 */
export default async function PlannerHome() {
  const viewer = await getPlannerViewer();
  if (viewer === "signed-out") redirect("/login?next=/planner");
  if (viewer === "denied") notFound();

  const projects = await listPlannerProjects(viewer.userId);

  return (
    <SiteChrome contentStyle={{ background: "#040815", paddingBottom: 0 }}>
      <ProjectList projects={projects} />
    </SiteChrome>
  );
}
