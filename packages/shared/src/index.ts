import { z } from "zod";

// ---- Roles & plans -------------------------------------------------------

export const roles = ["owner", "admin", "member", "guest"] as const;
export const roleSchema = z.enum(roles);
export type Role = z.infer<typeof roleSchema>;

/** Roles that count toward a plan's member cap. Guests are always free. */
export const billableRoles: readonly Role[] = ["owner", "admin", "member"];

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

// ---- Workspaces ----------------------------------------------------------

export const createWorkspaceInput = z.object({
  name: z.string().trim().min(1).max(80),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceInput>;

export const workspaceDto = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  plan: planSchema,
  role: roleSchema,
  createdAt: z.string(),
});
export type WorkspaceDto = z.infer<typeof workspaceDto>;

export const memberDto = z.object({
  userId: z.string(),
  name: z.string(),
  email: z.string(),
  role: roleSchema,
});
export type MemberDto = z.infer<typeof memberDto>;

// ---- Invites -------------------------------------------------------------

export const createInviteInput = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: roleSchema.exclude(["owner"]).default("member"),
});
export type CreateInviteInput = z.infer<typeof createInviteInput>;

export const inviteDto = z.object({
  id: z.string(),
  email: z.string(),
  role: roleSchema,
  token: z.string(),
  expiresAt: z.string(),
});
export type InviteDto = z.infer<typeof inviteDto>;

// ---- Projects & tasks (used from week 2) ---------------------------------

export const createProjectInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(5_000).optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectInput>;

export const priorities = ["none", "low", "medium", "high", "urgent"] as const;
export const prioritySchema = z.enum(priorities);
export type Priority = z.infer<typeof prioritySchema>;
