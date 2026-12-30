import {
  boolean,
  foreignKey,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { orgRoles, plans, priorities, workspaceRoles, workspaceVisibilities } from "@crewline/shared";

/*
 * Tenancy model
 * - Every tenant-owned row carries an immutable organization_id.
 * - Postgres Row-Level Security (migration 0001_rls.sql) limits every query made
 *   through withOrg() to rows where organization_id = the session's org.
 * - Child tables use composite foreign keys (parent_id, organization_id) so a row can
 *   never point at a parent in a different org, even through a bug in app code.
 */

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const orgId = () => text("organization_id").notNull();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const orgRoleEnum = pgEnum("org_role", orgRoles);
export const workspaceRoleEnum = pgEnum("workspace_role", workspaceRoles);
export const visibilityEnum = pgEnum("workspace_visibility", workspaceVisibilities);
export const planEnum = pgEnum("plan", plans);
export const priorityEnum = pgEnum("priority", priorities);
export const joinStatusEnum = pgEnum("join_status", ["pending", "approved", "rejected"]);

// ---- Organizations -------------------------------------------------------

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  plan: planEnum("plan").notNull().default("free"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---- Better Auth tables (shape required by better-auth) -------------------

export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    /** Set once, when the user creates or joins an org. A trigger blocks any later change. */
    organizationId: text("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.organizationId)],
);

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---- Org membership, domains, invites, join requests ---------------------

export const orgMembers = pgTable(
  "org_members",
  {
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: orgRoleEnum("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId] }), unique().on(t.userId)],
);

export const orgDomains = pgTable(
  "org_domains",
  {
    id: id(),
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    verificationToken: text("verification_token").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.organizationId, t.domain),
    // A domain can be verified by only one org in the whole system.
    uniqueIndex("org_domains_verified_domain").on(t.domain).where(sql`verified_at is not null`),
  ],
);

export const invites = pgTable(
  "invites",
  {
    id: id(),
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: orgRoleEnum("role").notNull(),
    token: text("token").notNull().unique(),
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.organizationId, t.email)],
);

export const joinRequests = pgTable(
  "join_requests",
  {
    id: id(),
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: joinStatusEnum("status").notNull().default("pending"),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.userId)],
);

// ---- Workspaces ----------------------------------------------------------

export const workspaces = pgTable(
  "workspaces",
  {
    id: id(),
    organizationId: orgId().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    visibility: visibilityEnum("visibility").notNull().default("open"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.organizationId), unique("workspaces_id_org").on(t.id, t.organizationId)],
);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    organizationId: orgId(),
    workspaceId: text("workspace_id").notNull(),
    userId: text("user_id").notNull(),
    role: workspaceRoleEnum("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.userId] }),
    foreignKey({
      columns: [t.workspaceId, t.organizationId],
      foreignColumns: [workspaces.id, workspaces.organizationId],
    }).onDelete("cascade"),
    // The user must be a member of the same org.
    foreignKey({
      columns: [t.organizationId, t.userId],
      foreignColumns: [orgMembers.organizationId, orgMembers.userId],
    }).onDelete("cascade"),
  ],
);

// ---- Projects & tasks ----------------------------------------------------

export const projects = pgTable(
  "projects",
  {
    id: id(),
    organizationId: orgId(),
    workspaceId: text("workspace_id").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.organizationId),
    index().on(t.workspaceId),
    unique("projects_id_org").on(t.id, t.organizationId),
    foreignKey({
      columns: [t.workspaceId, t.organizationId],
      foreignColumns: [workspaces.id, workspaces.organizationId],
    }).onDelete("cascade"),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: id(),
    organizationId: orgId(),
    projectId: text("project_id").notNull(),
    parentId: text("parent_id"),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").notNull().default("todo"),
    priority: priorityEnum("priority").notNull().default("none"),
    /** Fractional index for drag-and-drop ordering. */
    position: text("position").notNull(),
    startAt: timestamp("start_at", { withTimezone: true }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.organizationId),
    index().on(t.projectId, t.position),
    foreignKey({
      columns: [t.projectId, t.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete("cascade"),
  ],
);

// ---- Audit log (append-only; see 0001_rls.sql) ---------------------------

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    /** Null only for events before the user belongs to an org (e.g. sign-up). */
    organizationId: text("organization_id"),
    actorUserId: text("actor_user_id"),
    action: text("action").notNull(),
    target: text("target"),
    ipAddress: text("ip_address"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.organizationId, t.createdAt)],
);

// ---- Waitlist (pre-launch; platform-owned, not tenant data) ---------------
// Deliberately has no organization_id: signups come from the public landing page before
// any org exists. app_user has no grants on it; only system.ts (owner role) reads/writes it.

export const waitlist = pgTable("waitlist", {
  id: id(),
  email: text("email").notNull().unique(),
  companySize: text("company_size"),
  currentTool: text("current_tool"),
  role: text("role"),
  source: text("source"),
  ipAddress: text("ip_address"),
  createdAt: createdAt(),
});
