/**
 * The Planner's plan document: what one project holds, and the one function
 * that turns anything claiming to be a plan into one.
 *
 * Shared by the browser and the server. The editor normalizes what it loads,
 * and the save action normalizes again before writing — a server action is
 * reachable by a plain POST, so the copy in MongoDB is only ever what this
 * file says a plan is, whatever the client sent.
 *
 * The shape is the one the stand-alone "Build Season Planner" HTML file saved
 * as JSON, so a file exported from that page imports here unchanged.
 */

export const PLAN_APP_ID = "aperture-planner";

export const PLAN_STATUSES = [
  { k: "not-started", label: "Not started", c: "#7b8bbd" },
  { k: "in-progress", label: "In progress", c: "#2f7bff" },
  { k: "blocked", label: "Blocked", c: "#ff4d6d" },
  { k: "review", label: "In review", c: "#a98bff" },
  { k: "done", label: "Done", c: "#2ee6a0" },
] as const;

export const PLAN_PRIORITIES = [
  { k: "low", label: "Low", c: "#6f7fb0" },
  { k: "medium", label: "Medium", c: "#38d6ff" },
  { k: "high", label: "High", c: "#ffc72c" },
  { k: "critical", label: "Critical", c: "#ff4d6d" },
] as const;

export type PlanStatus = (typeof PLAN_STATUSES)[number]["k"];
export type PlanPriority = (typeof PLAN_PRIORITIES)[number]["k"];

export const STATUS_BY_KEY = Object.fromEntries(PLAN_STATUSES.map((s) => [s.k, s])) as Record<
  PlanStatus,
  (typeof PLAN_STATUSES)[number]
>;
export const PRIORITY_BY_KEY = Object.fromEntries(PLAN_PRIORITIES.map((p) => [p.k, p])) as Record<
  PlanPriority,
  (typeof PLAN_PRIORITIES)[number]
>;
export const PRIORITY_RANK: Record<PlanPriority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export const STATUS_RANK = Object.fromEntries(PLAN_STATUSES.map((s, i) => [s.k, i])) as Record<PlanStatus, number>;

export type PlanDecision = { id: string; date: string; by: string; text: string };
export type PlanSubteam = { id: string; name: string; color: string };
export type PlanWorkstream = {
  id: string;
  name: string;
  color: string;
  owner: string;
  start: string;
  due: string;
  status: PlanStatus;
  description: string;
  decisions: PlanDecision[];
};
export type PlanTask = {
  id: string;
  title: string;
  workstream: string;
  subteams: string[];
  assignee: string;
  start: string;
  due: string;
  status: PlanStatus;
  priority: PlanPriority;
  progress: number;
  description: string;
  decisions: PlanDecision[];
  /** Ids of tasks that must be done before this one can be marked done. */
  dependsOn: string[];
  /** Named single-day checkpoints, shown on the task's row in the timeline. */
  milestones: PlanMilestone[];
};
export type PlanMilestone = { id: string; name: string; date: string };
export type PlanMeta = {
  teamNumber: string;
  teamName: string;
  season: string;
  kickoff: string;
  firstEvent: string;
  firstEventName: string;
};
export type Plan = {
  meta: PlanMeta;
  subteams: PlanSubteam[];
  workstreams: PlanWorkstream[];
  tasks: PlanTask[];
};

/** A plan bigger than this is not a plan somebody is editing by hand. */
export const MAX_PLAN_BYTES = 2_000_000;
const MAX_TASKS = 3000;
const MAX_WORKSTREAMS = 200;
const MAX_SUBTEAMS = 100;
const MAX_DECISIONS = 500;
const MAX_TEXT = 10_000;
const MAX_LINE = 300;

export const MAX_PROJECT_NAME = 120;

/* ------------------------------------------------------------------ helpers */

export const uid = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 9)}`;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function line(value: unknown, max = MAX_LINE): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, max);
}
function text(value: unknown): string {
  return String(value ?? "").slice(0, MAX_TEXT);
}
function date(value: unknown): string {
  const s = String(value ?? "");
  return ISO_DATE.test(s) && !Number.isNaN(Date.parse(s)) ? s : "";
}
/** Colours end up in style attributes, so only a plain hex colour gets through. */
function color(value: unknown, fallback = "#2f7bff"): string {
  const s = String(value ?? "");
  return HEX_COLOR.test(s) ? s.toLowerCase() : fallback;
}
function id(value: unknown, prefix: string): string {
  const s = String(value ?? "").replace(/[^\w-]/g, "").slice(0, 64);
  return s || uid(prefix);
}
function status(value: unknown): PlanStatus {
  return typeof value === "string" && value in STATUS_BY_KEY ? (value as PlanStatus) : "not-started";
}
function priority(value: unknown): PlanPriority {
  return typeof value === "string" && value in PRIORITY_BY_KEY ? (value as PlanPriority) : "medium";
}
function list(value: unknown, max: number): any[] {
  return (Array.isArray(value) ? value : []).filter((v) => v && typeof v === "object").slice(0, max);
}
function uniqueIds<T extends { id: string }>(items: T[], prefix: string): T[] {
  const seen = new Set<string>();
  return items.map((item) => {
    const next = seen.has(item.id) ? { ...item, id: uid(prefix) } : item;
    seen.add(next.id);
    return next;
  });
}

function decisions(value: unknown): PlanDecision[] {
  return uniqueIds(
    list(value, MAX_DECISIONS)
      .filter((d) => d.text || d.note)
      .map((d) => ({ id: id(d.id, "d"), date: date(d.date), by: line(d.by), text: text(d.text ?? d.note) })),
    "d"
  );
}

const MAX_MILESTONES = 50;

/** A milestone is a day, so one without a valid date is dropped. Kept in date order. */
function milestones(value: unknown): PlanMilestone[] {
  return uniqueIds(
    list(value, MAX_MILESTONES)
      .map((m) => ({ id: id(m.id, "m"), name: line(m.name) || "Milestone", date: date(m.date) }))
      .filter((m) => m.date)
      .sort((a, b) => a.date.localeCompare(b.date)),
    "m"
  );
}

/* --------------------------------------------------------------- normalize */

export function defaultSubteams(): PlanSubteam[] {
  return [
    { id: "cad", name: "CAD", color: "#38d6ff" },
    { id: "fab", name: "Fabrication", color: "#ff8a3d" },
    { id: "elec", name: "Electrical", color: "#ffe14d" },
    { id: "prog", name: "Programming", color: "#8c7bff" },
    { id: "safety", name: "Safety", color: "#ff4d6d" },
    { id: "biz", name: "Business", color: "#2ee6a0" },
    { id: "mktg", name: "Marketing", color: "#ff6fd8" },
  ];
}

export function emptyMeta(): PlanMeta {
  return { teamNumber: "", teamName: "", season: "", kickoff: "", firstEvent: "", firstEventName: "" };
}

/**
 * Anything in, a valid plan out — or an error saying why it is not one.
 *
 * Unknown statuses become "not started", bad dates become no date, sub-team
 * references to sub-teams that do not exist are dropped, and duplicate ids are
 * replaced so React keys and edits stay unambiguous.
 */
export function normalizePlan(input: unknown): Plan {
  const d = input as any;
  if (!d || typeof d !== "object" || !Array.isArray(d.tasks) || !Array.isArray(d.workstreams)) {
    throw new Error("This isn't a planner project (it has no tasks or workstreams).");
  }
  const m = d.meta && typeof d.meta === "object" ? d.meta : {};
  const meta: PlanMeta = {
    teamNumber: line(m.teamNumber, 40),
    teamName: line(m.teamName),
    season: line(m.season),
    kickoff: date(m.kickoff),
    firstEvent: date(m.firstEvent),
    firstEventName: line(m.firstEventName),
  };

  const rawSubteams = list(d.subteams, MAX_SUBTEAMS);
  const subteams = uniqueIds(
    (Array.isArray(d.subteams) ? rawSubteams : defaultSubteams()).map((s: any) => ({
      id: id(s.id, "st"),
      name: line(s.name) || "Sub-team",
      color: color(s.color),
    })),
    "st"
  );

  const workstreams = uniqueIds(
    list(d.workstreams, MAX_WORKSTREAMS).map((w) => ({
      id: id(w.id, "ws"),
      name: line(w.name) || "Workstream",
      color: color(w.color),
      owner: line(w.owner),
      start: date(w.start),
      due: date(w.due),
      status: status(w.status),
      description: text(w.description),
      decisions: decisions(w.decisions),
    })),
    "ws"
  );

  const subteamIds = new Set(subteams.map((s) => s.id));
  const workstreamIds = new Set(workstreams.map((w) => w.id));
  const tasks = uniqueIds(
    list(d.tasks, MAX_TASKS).map((t) => {
      const ws = String(t.workstream ?? "");
      const st = status(t.status);
      return {
        id: id(t.id, "t"),
        title: line(t.title) || "Untitled task",
        workstream: workstreamIds.has(ws) ? ws : "",
        subteams: [...new Set<string>((Array.isArray(t.subteams) ? t.subteams : []).map(String))].filter((x) =>
          subteamIds.has(x)
        ),
        assignee: line(t.assignee),
        start: date(t.start),
        due: date(t.due),
        status: st,
        priority: priority(t.priority),
        progress: st === "done" ? 100 : Math.max(0, Math.min(100, Math.round(Number(t.progress) || 0))),
        description: text(t.description),
        decisions: decisions(t.decisions),
        dependsOn: (Array.isArray(t.dependsOn) ? t.dependsOn : []).map(String).slice(0, MAX_DEPENDENCIES),
        milestones: milestones(t.milestones),
      };
    }),
    "t"
  );

  return { meta, subteams, workstreams, tasks: dependencies(tasks) };
}

const MAX_DEPENDENCIES = 100;

/**
 * Keeps only dependencies on tasks that exist (not the task itself, no
 * repeats), then breaks any cycle: a task in a loop could never be finished.
 * A depth-first walk drops each edge that points back into the current path.
 */
function dependencies(tasks: PlanTask[]): PlanTask[] {
  const ids = new Set(tasks.map((t) => t.id));
  const cleaned = tasks.map((t) => ({
    ...t,
    dependsOn: [...new Set(t.dependsOn)].filter((d) => d !== t.id && ids.has(d)),
  }));
  const byId = new Map(cleaned.map((t) => [t.id, t]));
  const state = new Map<string, 1 | 2>(); // 1 = on the current path, 2 = finished
  for (const root of cleaned) {
    if (state.has(root.id)) continue;
    // Iterative, so a long chain of dependencies cannot overflow the stack.
    const stack: { t: PlanTask; i: number }[] = [{ t: root, i: 0 }];
    state.set(root.id, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top.i >= top.t.dependsOn.length) {
        state.set(top.t.id, 2);
        stack.pop();
        continue;
      }
      const dep = top.t.dependsOn[top.i];
      const s = state.get(dep);
      if (s === 1) {
        top.t.dependsOn.splice(top.i, 1); // back edge: drop it
      } else {
        top.i++;
        if (s === undefined) {
          state.set(dep, 1);
          stack.push({ t: byId.get(dep)!, i: 0 });
        }
      }
    }
  }
  return cleaned;
}

/** The unfinished tasks this one is waiting on. */
export function openDependencies(tasks: PlanTask[], task: Pick<PlanTask, "dependsOn">): PlanTask[] {
  if (!task.dependsOn.length) return [];
  const want = new Set(task.dependsOn);
  return tasks.filter((t) => want.has(t.id) && !isDone(t));
}

/** Tasks that list this one as a dependency. */
export function dependentsOf(tasks: PlanTask[], taskId: string): PlanTask[] {
  return tasks.filter((t) => t.dependsOn.includes(taskId));
}

/**
 * Whether making `taskId` depend on `depId` would close a loop — that is,
 * whether `depId` already depends on `taskId`, directly or through others.
 */
export function wouldCreateCycle(tasks: PlanTask[], taskId: string, depId: string): boolean {
  if (taskId === depId) return true;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const stack = [depId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === taskId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(byId.get(cur)?.dependsOn ?? []));
  }
  return false;
}

/** The message shown when a task cannot be marked done yet, or null when it can. */
export function completionBlocker(tasks: PlanTask[], task: Pick<PlanTask, "title" | "dependsOn">): string | null {
  const open = openDependencies(tasks, task);
  if (!open.length) return null;
  const names = open.slice(0, 2).map((t) => `“${t.title}”`).join(", ");
  const more = open.length > 2 ? ` and ${open.length - 2} more` : "";
  return `“${task.title}” is waiting on ${names}${more}. Finish ${open.length === 1 ? "it" : "those"} first.`;
}

/* --------------------------------------------------------------- templates */

export function blankPlan(): Plan {
  const ws = (wsId: string, name: string, c: string): PlanWorkstream => ({
    id: wsId, name, color: c, owner: "", start: "", due: "", status: "not-started", description: "", decisions: [],
  });
  return {
    meta: emptyMeta(),
    subteams: defaultSubteams(),
    workstreams: [
      ws("ws_robot", "Robot", "#ffc72c"),
      ws("ws_scout", "Scouting App", "#38d6ff"),
      ws("ws_docs", "Documentation", "#a98bff"),
      ws("ws_mktg", "Marketing", "#ff6fd8"),
    ],
    tasks: [],
  };
}

function dec(d: string, by: string, t: string): PlanDecision {
  return { id: uid("d"), date: d, by, text: t };
}

/** The 2027 build season from the original planner, as a worked example. */
export function examplePlan(): Plan {
  const W = (
    wsId: string, name: string, c: string, owner: string, start: string, due: string,
    st: PlanStatus, description: string, ds: PlanDecision[] = []
  ): PlanWorkstream => ({ id: wsId, name, color: c, owner, start, due, status: st, description, decisions: ds });

  const workstreams = [
    W("ws_robot", "Robot", "#ffc72c", "Build Captain", "2026-11-01", "2027-03-01", "in-progress",
      "Design, build, wire and program the competition robot from kickoff through stop-build and driver practice.",
      [dec("2026-12-06", "Mentors + Captains", "Weight budget: design to 10 lb under the game's robot weight limit so there is room for late mechanism changes."),
       dec("2026-12-10", "Build Captain", "Practice chassis will be built from last season's spare swerve modules so programming and drivers get a driving robot by Week 3.")]),
    W("ws_scout", "Scouting App", "#38d6ff", "Scouting Lead", "2026-11-15", "2027-02-26", "in-progress",
      "Offline-first scouting app for match + pit scouting, with a pick-list dashboard for alliance selection.",
      [dec("2026-11-22", "Programming + Business", "Build the app as an offline-first web app; tablets transfer match data to the lead laptop by QR code so we never depend on venue Wi-Fi.")]),
    W("ws_docs", "Documentation", "#a98bff", "Business Lead", "2026-11-01", "2027-03-01", "in-progress",
      "Engineering notebook, award submissions, safety manual, technical binder and budget tracking.",
      [dec("2026-12-01", "Business Lead", "Engineering notebook entries are due every Sunday night; each sub-team lead owns their section.")]),
    W("ws_mktg", "Marketing", "#ff6fd8", "Marketing Lead", "2026-10-15", "2027-03-03", "in-progress",
      "Sponsors, social media, team apparel, pit display and the robot reveal.",
      [dec("2026-11-12", "Marketing Lead", "All public-facing material uses navy blue + gold, the RoboCats logo, and the full name \"Team 2137 · The Oxford RoboCats\".")]),
  ];

  const T = (
    title: string, ws: string, subteams: string[], assignee: string, start: string, due: string,
    st: PlanStatus, pr: PlanPriority, progress: number, description = "", ds: PlanDecision[] = []
  ): PlanTask => ({ id: uid("t"), title, workstream: ws, subteams, assignee, start, due, status: st, priority: pr, progress, description, decisions: ds, dependsOn: [], milestones: [] });

  const tasks = [
    // ---------- Robot ----------
    T("Kickoff game & rules analysis", "ws_robot", ["cad", "prog", "fab", "elec", "biz"], "Whole team", "2027-01-09", "2027-01-10", "not-started", "critical", 0,
      "Read the game manual together, break into groups by game element, list every way to score and every penalty risk."),
    T("Strategy priorities & robot requirements", "ws_robot", ["cad", "prog"], "Strategy group", "2027-01-10", "2027-01-13", "not-started", "critical", 0,
      "Rank scoring actions by points-per-second and difficulty. Output: a one-page robot requirements list signed off by captains."),
    T("Drivetrain decision & swerve module refresh", "ws_robot", ["cad", "fab", "elec"], "Drivetrain lead", "2026-12-01", "2027-01-16", "in-progress", "high", 60,
      "Rebuild and re-test modules; order spare wheels and bearings.",
      [dec("2026-12-08", "Build Captain", "Stay with swerve: two seasons of experience and the code base is ready. Re-evaluate only if the game rewards a tank drive's pushing power.")]),
    T("Prototype intake concepts", "ws_robot", ["cad", "fab"], "Intake group", "2027-01-11", "2027-01-20", "not-started", "high", 0,
      "Build at least 3 quick wood/polycarb prototypes. Record videos for the engineering notebook."),
    T("Prototype scoring mechanism", "ws_robot", ["cad", "fab"], "Scoring group", "2027-01-11", "2027-01-22", "not-started", "high", 0),
    T("Full robot CAD (V1)", "ws_robot", ["cad"], "CAD Lead", "2027-01-16", "2027-02-01", "not-started", "critical", 0,
      "Complete assembly with weight estimate, frame perimeter check and electrical space reserved."),
    T("CAD design review", "ws_robot", ["cad", "prog", "elec", "safety"], "Mentors + leads", "2027-02-01", "2027-02-02", "not-started", "high", 0,
      "Review against requirements, weight budget, serviceability and pinch points."),
    T("Practice chassis build", "ws_robot", ["fab", "elec"], "Fabrication Lead", "2027-01-12", "2027-01-23", "not-started", "high", 0),
    T("Competition drivetrain fabrication", "ws_robot", ["fab"], "Fabrication Lead", "2027-01-20", "2027-01-31", "not-started", "high", 0),
    T("Mechanism fabrication & assembly", "ws_robot", ["fab", "cad"], "Fabrication Lead", "2027-02-02", "2027-02-16", "not-started", "critical", 0),
    T("Electrical panel layout & wiring", "ws_robot", ["elec"], "Electrical Lead", "2027-01-25", "2027-02-12", "not-started", "high", 0,
      "Follow team wiring standard: labeled CAN, strain relief, breaker map on the panel."),
    T("Pre-season wiring standard & spares inventory", "ws_robot", ["elec"], "Electrical Lead", "2026-11-15", "2026-12-12", "in-progress", "medium", 80,
      "Count motor controllers, breakers, wire, connectors; order what's missing before vendor backorders hit."),
    T("Swerve drive code & odometry", "ws_robot", ["prog"], "Programming Lead", "2026-12-01", "2027-01-23", "in-progress", "high", 40),
    T("Vision / AprilTag alignment", "ws_robot", ["prog", "elec"], "Vision group", "2027-01-25", "2027-02-19", "not-started", "medium", 0),
    T("Autonomous routines", "ws_robot", ["prog"], "Programming Lead", "2027-02-05", "2027-02-26", "not-started", "high", 0,
      "Minimum: one reliable scoring auto from every starting position."),
    T("Competition bumpers (navy & gold numbers)", "ws_robot", ["fab", "mktg"], "Fabrication Lead", "2027-02-08", "2027-02-20", "not-started", "medium", 0),
    T("Weight check & inspection checklist", "ws_robot", ["fab", "elec", "safety"], "Safety Captain", "2027-02-22", "2027-02-27", "not-started", "high", 0,
      "Dry-run inspection against the current game manual's robot rules."),
    T("Drive team selection & driver practice", "ws_robot", ["prog", "safety"], "Drive Coach", "2027-02-17", "2027-03-03", "not-started", "high", 0),
    T("Shop safety training & machine sign-offs", "ws_robot", ["safety"], "Safety Captain", "2026-11-01", "2026-12-19", "in-progress", "critical", 75,
      "Every student signed off on each machine they use before kickoff."),
    T("Battery handling & lifting procedures", "ws_robot", ["safety", "elec"], "Safety Captain", "2027-01-09", "2027-01-16", "not-started", "medium", 0),
    // ---------- Scouting App ----------
    T("Offline app framework & QR sync", "ws_scout", ["prog"], "Scouting Lead", "2026-11-15", "2026-12-20", "in-progress", "high", 65),
    T("Define game-specific data fields", "ws_scout", ["prog", "biz"], "Scouting Lead", "2027-01-10", "2027-01-17", "not-started", "high", 0,
      "Fields come straight from the strategy priorities list so data matches how we'll pick."),
    T("Match & pit scouting screens", "ws_scout", ["prog"], "App developers", "2027-01-18", "2027-02-05", "not-started", "high", 0),
    T("Analytics dashboard & pick list", "ws_scout", ["prog", "biz"], "App developers", "2027-02-01", "2027-02-22", "not-started", "medium", 0),
    T("Scout training with match video", "ws_scout", ["biz", "prog"], "Scouting Lead", "2027-02-20", "2027-02-26", "not-started", "medium", 0),
    // ---------- Documentation ----------
    T("Weekly engineering notebook entries", "ws_docs", ["cad", "fab", "elec", "prog"], "Sub-team leads", "2027-01-09", "2027-03-01", "not-started", "medium", 0),
    T("Impact Award essay & documentation", "ws_docs", ["biz", "mktg"], "Business Lead", "2026-11-01", "2027-01-31", "in-progress", "high", 30,
      "Confirm the official submission deadline on the FIRST site and set this due date a week earlier."),
    T("Update team safety manual", "ws_docs", ["safety"], "Safety Captain", "2026-12-01", "2027-01-08", "in-progress", "medium", 50),
    T("Technical binder & robot fact sheet", "ws_docs", ["cad", "biz"], "CAD Lead", "2027-02-15", "2027-03-01", "not-started", "medium", 0),
    T("Season budget & BOM tracking", "ws_docs", ["biz"], "Treasurer", "2027-01-09", "2027-03-01", "not-started", "medium", 0),
    // ---------- Marketing ----------
    T("Sponsor renewal letters & thank-yous", "ws_mktg", ["biz", "mktg"], "Business Lead", "2026-10-15", "2026-12-11", "done", "high", 100, "",
      [dec("2026-11-05", "Business Lead", "Keep the same three sponsor tiers as last season; every sponsor gets a robot logo spot at tier 2 and above.")]),
    T("Holiday community demo", "ws_mktg", ["mktg", "safety"], "Marketing Lead", "2026-12-05", "2026-12-05", "done", "low", 100),
    T("Kickoff social media campaign", "ws_mktg", ["mktg"], "Social media team", "2027-01-04", "2027-01-12", "not-started", "medium", 0),
    T("Weekly build-season update posts", "ws_mktg", ["mktg"], "Social media team", "2027-01-12", "2027-03-01", "not-started", "low", 0),
    T("Team shirts & buttons", "ws_mktg", ["mktg", "biz"], "Marketing Lead", "2027-01-15", "2027-02-12", "blocked", "medium", 20,
      "Blocked: waiting on final sponsor logo list for the shirt back.",
      [dec("2027-01-02", "Marketing Lead", "Navy shirts with gold print; order date locked once sponsor list is final.")]),
    T("Pit display & banner", "ws_mktg", ["mktg", "cad", "fab"], "Marketing Lead", "2027-02-01", "2027-02-26", "not-started", "medium", 0),
    T("Robot reveal video", "ws_mktg", ["mktg", "prog"], "Media team", "2027-02-24", "2027-03-03", "not-started", "medium", 0),
  ];

  const byTitle = (title: string) => tasks.find((t) => t.title === title)!;
  const needs = (title: string, ...deps: string[]) => { byTitle(title).dependsOn = deps.map((d) => byTitle(d).id); };
  needs("Strategy priorities & robot requirements", "Kickoff game & rules analysis");
  needs("Full robot CAD (V1)", "Strategy priorities & robot requirements", "Prototype intake concepts", "Prototype scoring mechanism");
  needs("CAD design review", "Full robot CAD (V1)");
  needs("Mechanism fabrication & assembly", "CAD design review");
  needs("Autonomous routines", "Swerve drive code & odometry");
  needs("Weight check & inspection checklist", "Mechanism fabrication & assembly", "Electrical panel layout & wiring", "Competition bumpers (navy & gold numbers)");
  needs("Define game-specific data fields", "Strategy priorities & robot requirements");
  needs("Match & pit scouting screens", "Define game-specific data fields", "Offline app framework & QR sync");
  needs("Team shirts & buttons", "Sponsor renewal letters & thank-yous");

  const mark = (title: string, name: string, d: string) => { byTitle(title).milestones.push({ id: uid("m"), name, date: d }); };
  mark("Full robot CAD (V1)", "Drivetrain & frame CAD frozen", "2027-01-24");
  mark("Mechanism fabrication & assembly", "Robot driving with mechanisms", "2027-02-12");
  mark("Swerve drive code & odometry", "Practice chassis driving", "2027-01-17");
  mark("Match & pit scouting screens", "Beta build on tablets", "2027-01-29");
  mark("Impact Award essay & documentation", "First full draft", "2027-01-10");

  return {
    meta: {
      teamNumber: "2137",
      teamName: "The Oxford RoboCats",
      season: "2027 Build Season",
      kickoff: "2027-01-09",
      firstEvent: "2027-03-05",
      firstEventName: "First competition",
    },
    subteams: defaultSubteams(),
    workstreams,
    tasks,
  };
}

/* ------------------------------------------------------------ date helpers */

const pad = (n: number) => String(n).padStart(2, "0");
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => toISO(new Date());
export const parseISO = (iso: string) => new Date(iso + "T00:00:00");
export const addDays = (iso: string, n: number) => {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
};
export const daysBetween = (a: string, b: string) => Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 864e5);
export const fmtDate = (iso: string, opt: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) =>
  iso ? parseISO(iso).toLocaleDateString(undefined, opt) : "—";
export const fmtLong = (iso: string) => fmtDate(iso, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
export const relDays = (iso: string) => {
  if (!iso) return "";
  const n = daysBetween(todayISO(), iso);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days late`;
};

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const isDone = (t: PlanTask) => t.status === "done";
export const progressOf = (t: PlanTask) => (isDone(t) ? 100 : clamp(+t.progress || 0, 0, 100));
export const isOverdue = (t: PlanTask) => !!t.due && !isDone(t) && t.due < todayISO();
export const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
