import { and, count, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  addWorkspaceMemberInput,
  createProjectInput,
  createWorkspaceInput,
  planLimits,
  type WorkspaceDto,
  type WorkspaceRole,
} from "@crewline/shared";
import type { Db } from "../db/client.js";
import { orgMembers, organizations, projects, user, workspaceMembers, workspaces } from "../db/schema.js";
import { audit } from "../db/system.js";
import { withOrg, type Tx } from "../db/tenant.js";
import { clientIp, deniedNotFound, requireOrg, type OrgCtx } from "../lib/access.js";
import { HttpError, forbidden, parse } from "../lib/errors.js";

type WsParams = { workspaceId: string };

/**
 * Workspace permissions (on top of org isolation, which RLS enforces):
 * - view:   org admin, any org user if the workspace is open, or an explicit workspace member
 * - edit:   can view and org role is admin/member (viewers are read-only)
 * - manage: org admin or workspace owner (membership, visibility)
 */
function access(ctx: OrgCtx, ws: typeof workspaces.$inferSelect, myRole: WorkspaceRole | null) {
  const canView = ctx.role === "admin" || ws.visibility === "open" || myRole !== null;
  return {
    canView,
    canEdit: canView && ctx.role !== "viewer",
    canManage: ctx.role === "admin" || myRole === "owner",
  };
}

async function loadWorkspace(tx: Tx, ctx: OrgCtx, workspaceId: string) {
  const [row] = await tx
    .select({ ws: workspaces, myRole: workspaceMembers.role })
    .from(workspaces)
    .leftJoin(
      workspaceMembers,
      and(eq(workspaceMembers.workspaceId, workspaces.id), eq(workspaceMembers.userId, ctx.userId)),
    )
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!row) return null;
  const a = access(ctx, row.ws, row.myRole);
  return a.canView ? { ...row, ...a } : null;
}

const toDto = (ws: typeof workspaces.$inferSelect, myRole: WorkspaceRole | null, a: ReturnType<typeof access>): WorkspaceDto => ({
  id: ws.id, name: ws.name, visibility: ws.visibility, myRole, canEdit: a.canEdit, canManage: a.canManage,
});

export async function workspaceRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;

  app.get("/api/workspaces", async (req): Promise<WorkspaceDto[]> => {
    const ctx = requireOrg(req);
    const rows = await withOrg(db, ctx, (tx) =>
      tx
        .select({ ws: workspaces, myRole: workspaceMembers.role })
        .from(workspaces)
        .leftJoin(
          workspaceMembers,
          and(eq(workspaceMembers.workspaceId, workspaces.id), eq(workspaceMembers.userId, ctx.userId)),
        )
        .orderBy(workspaces.createdAt),
    );
    return rows
      .map(({ ws, myRole }) => ({ ws, myRole, a: access(ctx, ws, myRole) }))
      .filter(({ a }) => a.canView)
      .map(({ ws, myRole, a }) => toDto(ws, myRole, a));
  });

  app.post("/api/workspaces", async (req, reply) => {
    const ctx = requireOrg(req, ["admin", "member"]);
    const input = parse(createWorkspaceInput, req.body);
    const ws = await withOrg(db, ctx, async (tx) => {
      const [created] = await tx
        .insert(workspaces)
        .values({ organizationId: ctx.orgId, name: input.name, visibility: input.visibility, createdBy: ctx.userId })
        .returning();
      await tx
        .insert(workspaceMembers)
        .values({ organizationId: ctx.orgId, workspaceId: created!.id, userId: ctx.userId, role: "owner" });
      return created!;
    });
    await audit(db, { orgId: ctx.orgId, actorUserId: ctx.userId, action: "workspace.created", target: ws.id, ipAddress: clientIp(req) });
    reply.code(201);
    return toDto(ws, "owner", access(ctx, ws, "owner"));
  });

  app.get<{ Params: WsParams }>("/api/workspaces/:workspaceId", async (req) => {
    const ctx = requireOrg(req);
    const w = await withOrg(db, ctx, (tx) => loadWorkspace(tx, ctx, req.params.workspaceId));
    if (!w) throw await deniedNotFound(db, req, ctx, "workspace", req.params.workspaceId);
    return toDto(w.ws, w.myRole, w);
  });

  app.get<{ Params: WsParams }>("/api/workspaces/:workspaceId/members", async (req) => {
    const ctx = requireOrg(req);
    const result = await withOrg(db, ctx, async (tx) => {
      if (!(await loadWorkspace(tx, ctx, req.params.workspaceId))) return null;
      return tx
        .select({ userId: user.id, name: user.name, email: user.email, role: workspaceMembers.role })
        .from(workspaceMembers)
        .innerJoin(user, eq(user.id, workspaceMembers.userId))
        .where(eq(workspaceMembers.workspaceId, req.params.workspaceId));
    });
    if (!result) throw await deniedNotFound(db, req, ctx, "workspace", req.params.workspaceId);
    return result;
  });

  app.post<{ Params: WsParams }>("/api/workspaces/:workspaceId/members", async (req, reply) => {
    const ctx = requireOrg(req);
    const input = parse(addWorkspaceMemberInput, req.body);
    const outcome = await withOrg(db, ctx, async (tx) => {
      const w = await loadWorkspace(tx, ctx, req.params.workspaceId);
      if (!w) return "not_found" as const;
      if (!w.canManage) throw forbidden("Only the workspace owner or an org admin can add members");
      // Only people already in this org can be added (RLS hides everyone else).
      const [target] = await tx.select().from(orgMembers).where(eq(orgMembers.userId, input.userId)).limit(1);
      if (!target) return "no_user" as const;
      await tx
        .insert(workspaceMembers)
        .values({ organizationId: ctx.orgId, workspaceId: w.ws.id, userId: input.userId, role: input.role })
        .onConflictDoUpdate({ target: [workspaceMembers.workspaceId, workspaceMembers.userId], set: { role: input.role } });
      return "ok" as const;
    });
    if (outcome === "not_found") throw await deniedNotFound(db, req, ctx, "workspace", req.params.workspaceId);
    if (outcome === "no_user") throw await deniedNotFound(db, req, ctx, "member", input.userId);
    await audit(db, {
      orgId: ctx.orgId, actorUserId: ctx.userId, action: "workspace.member_added",
      target: `${req.params.workspaceId}:${input.userId}`, ipAddress: clientIp(req), metadata: { role: input.role },
    });
    reply.code(201);
    return { userId: input.userId, role: input.role };
  });

  // ---- Projects ----------------------------------------------------------

  app.get<{ Params: WsParams }>("/api/workspaces/:workspaceId/projects", async (req) => {
    const ctx = requireOrg(req);
    const result = await withOrg(db, ctx, async (tx) => {
      if (!(await loadWorkspace(tx, ctx, req.params.workspaceId))) return null;
      return tx
        .select()
        .from(projects)
        .where(and(eq(projects.workspaceId, req.params.workspaceId), isNull(projects.archivedAt)))
        .orderBy(projects.createdAt);
    });
    if (!result) throw await deniedNotFound(db, req, ctx, "workspace", req.params.workspaceId);
    return result;
  });

  app.post<{ Params: WsParams }>("/api/workspaces/:workspaceId/projects", async (req, reply) => {
    const ctx = requireOrg(req);
    const input = parse(createProjectInput, req.body);
    const created = await withOrg(db, ctx, async (tx) => {
      const w = await loadWorkspace(tx, ctx, req.params.workspaceId);
      if (!w) return null;
      if (!w.canEdit) throw forbidden("Viewers can't create projects");
      const [org] = await tx.select({ plan: organizations.plan }).from(organizations);
      const cap = planLimits[org!.plan].activeProjects;
      if (cap !== null) {
        const [row] = await tx.select({ n: count() }).from(projects).where(isNull(projects.archivedAt));
        if ((row?.n ?? 0) >= cap) {
          throw new HttpError(402, `The ${org!.plan} plan includes ${cap} active projects. Upgrade or archive one.`, "plan_limit");
        }
      }
      const [p] = await tx
        .insert(projects)
        .values({ organizationId: ctx.orgId, workspaceId: w.ws.id, name: input.name, description: input.description, createdBy: ctx.userId })
        .returning();
      return p!;
    });
    if (!created) throw await deniedNotFound(db, req, ctx, "workspace", req.params.workspaceId);
    reply.code(201);
    return created;
  });
}
