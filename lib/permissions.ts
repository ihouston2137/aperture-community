export type PermissionGroup = {
  key: string;
  label: string;
  permissions: { key: string; label: string }[];
};

/**
 * Roles come in two kinds and they do not share a vocabulary.
 *
 * A `management` role grants access to parts of `/admin`. A `community` role is
 * a membership level — its name is the label a member wears in the portal, and
 * its permissions say what that level can reach on the member side. Both are
 * created and named by the Administrator; nothing here is a fixed list of
 * levels, only the set of things a level can be given.
 */
export const ROLE_KINDS = ["management", "community"] as const;
export type RoleKind = (typeof ROLE_KINDS)[number];

export function roleKind(value: unknown): RoleKind {
  return value === "community" ? "community" : "management";
}

export const permissionGroups: PermissionGroup[] = [
  {
    key: "content",
    label: "Content",
    permissions: [
      { key: "pages.manage", label: "Manage site pages" },
      { key: "staticHtml.manage", label: "Manage static HTML" },
      { key: "stories.manage", label: "Manage stories" },
      { key: "storyTemplates.manage", label: "Manage story templates" },
      { key: "collections.manage", label: "Manage collections" },
      { key: "profiles.manage", label: "Manage profiles" },
      { key: "calendar.manage", label: "Manage calendar events" },
      { key: "docs.manage", label: "Manage documentation" },
      {
        key: "docs.purge",
        label: "Permanently remove deleted documentation",
      },
      { key: "publications.manage", label: "Manage publications" },
      {
        key: "publications.purge",
        label: "Permanently remove deleted publications",
      },
    ],
  },
  {
    key: "contentDashboard",
    label: "Content dashboard",
    permissions: [
      { key: "content.dashboard", label: "Open the content dashboard" },
      { key: "content.public.view", label: "See public content" },
      { key: "content.public.edit", label: "Change public content" },
      { key: "content.protected.view", label: "See restricted content" },
      { key: "content.protected.edit", label: "Change restricted content" },
      { key: "content.published.view", label: "See live content" },
      { key: "content.published.edit", label: "Change live content" },
      { key: "content.draft.view", label: "See drafts" },
      { key: "content.draft.edit", label: "Change drafts" },
      {
        key: "content.navigation",
        label: "Change the site navigation from the dashboard",
      },
    ],
  },
  {
    key: "media",
    label: "Media",
    permissions: [
      { key: "media.view", label: "View media library" },
      { key: "media.upload", label: "Upload media" },
      { key: "media.delete", label: "Delete media" },
    ],
  },
  {
    key: "forms",
    label: "Forms",
    permissions: [
      { key: "forms.manage", label: "Manage forms" },
      { key: "forms.submissions", label: "View form submissions" },
    ],
  },
  {
    key: "design",
    label: "Design",
    permissions: [
      { key: "design.library", label: "Manage design library" },
      { key: "design.site", label: "Manage site design" },
      { key: "design.pwa", label: "Manage the app manifest and icons" },
      { key: "siteContent.manage", label: "Manage site content" },
      { key: "appearance.manage", label: "Manage appearance" },
    ],
  },
  {
    key: "community",
    label: "Community",
    permissions: [
      { key: "members.approve", label: "Approve members and set their level" },
      { key: "members.view", label: "View the member list" },
      { key: "members.relationships", label: "Link members to one another" },
      { key: "members.groups", label: "Put members into groups" },
      {
        key: "members.metadata",
        label: "Define metadata groups, and read every answer to them",
      },
      {
        key: "members.metadata.view",
        label: "Read answers to the metadata groups they are named on",
      },
      {
        key: "members.metadata.edit",
        label: "Fill in and change answers on the groups they are named on",
      },
      {
        key: "members.metadata.reports",
        label: "Open metadata reports for the groups they are named on",
      },
      { key: "registration.manage", label: "Manage registration settings" },
      {
        // Its own grant, and not `forms.submissions`. A form's answers are
        // whatever it asked for; a test result is a mark against a named
        // person, which is a different thing to be trusted with.
        key: "tests.results",
        label: "See test results and who scored what",
      },
      { key: "attendance.view", label: "See who attended events" },
      { key: "attendance.record", label: "Record event attendance" },
      {
        // A note explains an absence — an illness, a funeral, a job — and is
        // written to the organiser rather than to the room. Its own grant, so
        // seeing who is coming and reading why somebody is not are two
        // different things to be trusted with.
        key: "events.rsvp.notes",
        label: "Read the notes people leave with an RSVP",
      },
    ],
  },
  {
    key: "sponsorships",
    label: "Sponsorships",
    permissions: [
      /*
       * The four a membership level may also be given, first and in the same
       * order the community list offers them — helping with the programme and
       * running it are the same jobs, and reading the two lists side by side
       * should show that at a glance.
       */
      {
        key: "sponsorships.view",
        label: "View the dashboard, campaigns and sponsors",
      },
      {
        // Upload and download, never delete. Taking a sponsor's artwork off
        // the site is a decision about the record, which is the next grant
        // down — see `sponsorships.sponsors`.
        key: "sponsorships.logos",
        label: "Upload and download sponsor logos",
      },
      {
        key: "sponsorships.contacts",
        label: "Add and update sponsor contacts, and how to reach them",
      },
      {
        // The key keeps the older word: it is stored on every role that has
        // been granted this, and renaming it would quietly revoke them all.
        key: "sponsorships.closed",
        label: "View archived campaigns and what they raised",
      },

      /* And the four that only somebody running the programme is given. */
      {
        key: "sponsorships.assignments",
        label:
          "Put sponsors on campaigns, and set status, who looks after them, and recognition level",
      },
      {
        key: "sponsorships.sponsors",
        label: "Add and update sponsors, and delete their logos",
      },
      { key: "sponsorships.donations", label: "Add and update donations" },
      { key: "sponsorships.campaigns", label: "Add and update campaigns" },
      {
        key: "sponsorships.records",
        label: "Browse every campaign, sponsor and donation on file",
      },
      {
        key: "sponsorships.manage",
        label: "Everything above, plus levels, benefits and categories",
      },
    ],
  },
  {
    key: "planner",
    label: "Planner",
    permissions: [
      {
        // Each project is private to whoever created it; this grant is the
        // door to /planner, not a window onto anybody else's projects.
        key: "planner.use",
        label: "Create and manage their own Planner projects",
      },
    ],
  },
  {
    key: "system",
    label: "System",
    permissions: [
      { key: "analytics.view", label: "View site analytics" },
      { key: "analytics.manage", label: "Manage analytics settings" },
      { key: "email.manage", label: "Manage email settings" },
      { key: "users.manage", label: "Manage users and roles" },
    ],
  },
];

/**
 * What a membership level can be given. Deliberately about reaching things
 * rather than editing them — anything that edits site content is a management
 * permission, even when a member holds it.
 */
export const communityPermissionGroups: PermissionGroup[] = [
  {
    key: "portal",
    label: "Portal",
    permissions: [
      { key: "community.portal", label: "Sign in to the member portal" },
      { key: "community.directory", label: "Browse the member directory" },
      { key: "community.directory.contact", label: "See member phone numbers and emails" },
      { key: "community.profile", label: "Edit their own member profile" },
    ],
  },
  {
    key: "community-content",
    label: "Member content",
    permissions: [
      { key: "community.calendar", label: "View the community calendar" },
      { key: "community.docs", label: "Read member documentation" },
      { key: "community.collections", label: "View member collections" },
      { key: "community.publications", label: "Read member publications" },
      { key: "community.media", label: "View member media" },
    ],
  },
  {
    key: "community-participation",
    label: "Participation",
    permissions: [
      { key: "community.forms", label: "Submit member forms" },
      { key: "community.events.rsvp", label: "RSVP to events" },
      { key: "community.events.host", label: "Propose events" },
      {
        /*
         * The same keys the management group offers, and for the same reason
         * the RSVP notes below are shared: taking a register is a job done in
         * the room, and whoever is standing in it is usually a member — an
         * instructor, a group leader, whoever unlocked the hall — rather than
         * an administrator with the admin open.
         *
         * Two grants, not one. A level can be given the register to read
         * without being given the pencil: knowing who came to the last six
         * evenings is useful to a committee that has no business changing the
         * record. The other way round needs no second grant — recording
         * implies seeing, so a level given only the second is not left with a
         * sheet it cannot read.
         */
        key: "attendance.view",
        label: "See who attended events",
      },
      { key: "attendance.record", label: "Record event attendance" },
      {
        // The same key the management group offers: whoever organises an
        // evening needs to read why somebody cannot make it, and an organiser
        // is usually a member rather than an administrator.
        key: "events.rsvp.notes",
        label: "Read the notes people leave with an RSVP",
      },
      { key: "community.upload", label: "Upload to member collections" },
    ],
  },
  {
    /*
     * The two sponsorship jobs a membership level may be given.
     *
     * The same keys the management group offers, not copies of them: a
     * permission means one thing wherever it is granted, and two keys meaning
     * "may see the sponsorships dashboard" would be two things to keep in step
     * and one of them eventually forgotten.
     *
     * Only these four. Everything else about the programme — putting sponsors
     * on campaigns, the sponsor records, donations, campaigns themselves and
     * what a level is worth — stays with the management roles, because those
     * are decisions about how the community is funded rather than jobs
     * somebody helps with.
     */
    key: "community-sponsorships",
    label: "Sponsorships",
    permissions: [
      {
        key: "sponsorships.view",
        label: "View the dashboard, campaigns and sponsors",
      },
      { key: "sponsorships.logos", label: "Upload and download sponsor logos" },
      {
        key: "sponsorships.contacts",
        label: "Add and update sponsor contacts, and how to reach them",
      },
      {
        key: "sponsorships.closed",
        label: "View archived campaigns and what they raised",
      },
    ],
  },
  {
    /*
     * Reading test results, offered to membership levels as well.
     *
     * The people who mark a course are often the people taking the next one —
     * an instructor is a member — and a mark against a named person is a
     * different trust from the rest of the admin, so it is granted on its own.
     * The same key the management group offers, for the same reason the
     * sponsorship ones are: a permission means one thing wherever it is given.
     */
    key: "community-tests",
    label: "Tests",
    permissions: [
      { key: "tests.results", label: "See test results and who scored what" },
    ],
  },
  {
    // The same key the management group offers: a captain or sub-team lead
    // planning a season is usually a member, not an administrator.
    key: "community-planner",
    label: "Planner",
    permissions: [
      {
        key: "planner.use",
        label: "Create and manage their own Planner projects",
      },
    ],
  },
];

export const allPermissions: string[] = permissionGroups.flatMap((group) =>
  group.permissions.map((permission) => permission.key)
);

export const allCommunityPermissions: string[] = communityPermissionGroups.flatMap(
  (group) => group.permissions.map((permission) => permission.key)
);

export function permissionGroupsFor(kind: RoleKind): PermissionGroup[] {
  return kind === "community" ? communityPermissionGroups : permissionGroups;
}

export function allPermissionsFor(kind: RoleKind): string[] {
  return kind === "community" ? allCommunityPermissions : allPermissions;
}

export function permissionLabel(key: string): string {
  for (const group of [...permissionGroups, ...communityPermissionGroups]) {
    const found = group.permissions.find((permission) => permission.key === key);
    if (found) return found.label;
  }
  return key;
}

export const ADMINISTRATOR_ROLE_SLUG = "administrator";

/** The community role seeded on a fresh install, so registration always has a default. */
export const MEMBER_ROLE_SLUG = "member";

/* ------------------------------------------------------------- Membership */

/**
 * Where an account sits in the join process. `active` is the only state that
 * can sign in; everything else is reported to the person at the login form.
 */
export const MEMBERSHIP_STATUSES = ["pending", "active", "rejected", "suspended"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export function membershipStatus(value: unknown): MembershipStatus {
  return MEMBERSHIP_STATUSES.includes(value as MembershipStatus)
    ? (value as MembershipStatus)
    : "active";
}

export const membershipStatusLabels: Record<MembershipStatus, string> = {
  pending: "Awaiting approval",
  active: "Active",
  rejected: "Declined",
  suspended: "Suspended",
};
