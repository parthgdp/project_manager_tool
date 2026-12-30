import { z } from "zod";

export * from "./brand.js";

// ---- Roles ---------------------------------------------------------------
// Every user belongs to exactly one organization. There is no external guest role.

/** Organization-level roles. Viewers are read-only and free. */
export const orgRoles = ["admin", "member", "viewer"] as const;
export const orgRoleSchema = z.enum(orgRoles);
export type OrgRole = z.infer<typeof orgRoleSchema>;

/** Roles that use a paid seat. Viewers are always free. */
export const billableOrgRoles: readonly OrgRole[] = ["admin", "member"];

/** Workspace-level roles (on top of the org role). */
export const workspaceRoles = ["owner", "member"] as const;
export const workspaceRoleSchema = z.enum(workspaceRoles);
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;

/** open = everyone in the org can view; private = only workspace members (and org admins). */
export const workspaceVisibilities = ["open", "private"] as const;
export const workspaceVisibilitySchema = z.enum(workspaceVisibilities);
export type WorkspaceVisibility = z.infer<typeof workspaceVisibilitySchema>;

// ---- Plans ---------------------------------------------------------------

export const plans = ["free", "starter", "team", "business"] as const;
export const planSchema = z.enum(plans);
export type Plan = z.infer<typeof planSchema>;

export const planLimits: Record<
  Plan,
  { members: number; activeProjects: number | null; automationRuns: number }
> = {
  free: { members: 5, activeProjects: 3, automationRuns: 100 },
  starter: { members: 15, activeProjects: null, automationRuns: 1_000 },
  team: { members: 50, activeProjects: null, automationRuns: 10_000 },
  business: { members: 150, activeProjects: null, automationRuns: 50_000 },
};

// ---- Email domains -------------------------------------------------------

/** Consumer email providers. These can never be claimed as an organization's domain. */
export const personalEmailDomains = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "yahoo.com", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me",
  "protonmail.com", "gmx.com", "gmx.net", "mail.com", "zoho.com", "yandex.com", "hey.com",
  "fastmail.com", "tutanota.com", "qq.com", "163.com",
]);

export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

const domainRegex = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(domainRegex, "Enter a domain like acme.com")
  .refine((d) => !personalEmailDomains.has(d), "Personal email domains can't be claimed");

// ---- Organizations -------------------------------------------------------

export const createOrgInput = z.object({ name: z.string().trim().min(1).max(80) });

export const orgDto = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  plan: planSchema,
  role: orgRoleSchema,
});
export type OrgDto = z.infer<typeof orgDto>;

export type OrgMemberDto = { userId: string; name: string; email: string; role: OrgRole };

export const updateMemberInput = z.object({ role: orgRoleSchema });

export type DomainDto = {
  id: string;
  domain: string;
  verified: boolean;
  /** TXT record to add at the domain root to prove ownership. */
  txtRecord: string;
};
export const addDomainInput = z.object({ domain: domainSchema });

// ---- Invites & join requests --------------------------------------------

export const createInviteInput = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: orgRoleSchema.default("member"),
});
export type CreateInviteInput = z.input<typeof createInviteInput>;

export type InviteDto = { id: string; email: string; role: OrgRole; token: string; expiresAt: string };

export type JoinRequestDto = {
  id: string;
  userId: string;
  name: string;
  email: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
};
export const approveJoinInput = z.object({ role: orgRoleSchema.default("viewer") });

// ---- Workspaces ----------------------------------------------------------

export const createWorkspaceInput = z.object({
  name: z.string().trim().min(1).max(80),
  visibility: workspaceVisibilitySchema.default("open"),
});
export type CreateWorkspaceInput = z.input<typeof createWorkspaceInput>;

export type WorkspaceDto = {
  id: string;
  name: string;
  visibility: WorkspaceVisibility;
  /** The caller's workspace role, if they are an explicit member. */
  myRole: WorkspaceRole | null;
  canEdit: boolean;
  canManage: boolean;
};

export const addWorkspaceMemberInput = z.object({
  userId: z.string().min(1),
  role: workspaceRoleSchema.default("member"),
});

// ---- Me ------------------------------------------------------------------

export type MeDto = {
  user: { id: string; name: string; email: string; emailVerified: boolean };
  org: OrgDto | null;
  /** Set when the user signed up with a company domain that already has an org. */
  joinableOrg: { id: string; name: string } | null;
  pendingJoinRequest: { orgName: string; status: "pending" | "rejected" } | null;
  deactivated: boolean;
};

// ---- Audit ---------------------------------------------------------------

export type AuditDto = {
  id: string;
  action: string;
  actorUserId: string | null;
  actorEmail: string | null;
  ipAddress: string | null;
  target: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

// ---- Projects & tasks ----------------------------------------------------

export const createProjectInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(5_000).optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectInput>;

export const priorities = ["none", "low", "medium", "high", "urgent"] as const;
export const prioritySchema = z.enum(priorities);
export type Priority = z.infer<typeof prioritySchema>;

export * from "./pricing.js";

// ---- Waitlist (public landing page) ----------------------------------------

export const companySizes = ["1-9", "10-49", "50-149", "150-499", "500+"] as const;

export const waitlistInput = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  companySize: z.enum(companySizes).optional(),
  currentTool: z.string().trim().max(60).optional(),
  role: z.string().trim().max(80).optional(),
  /** utm_source or referrer, for knowing which channel works. */
  source: z.string().trim().max(120).optional(),
  /** Cloudflare Turnstile token from the widget. */
  turnstileToken: z.string().max(2048).optional(),
});
export type WaitlistInput = z.input<typeof waitlistInput>;
