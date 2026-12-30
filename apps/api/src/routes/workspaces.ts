import { and, count, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  billableRoles,
  createInviteInput,
  createProjectInput,
  createWorkspaceInput,
  planLimits,
  type InviteDto,
  type MemberDto,
  type WorkspaceDto,
} from "@crewline/shared";
import type { Db } from "../db/client.js";
import { invites, memberships, projects, user, workspaces } from "../db/schema.js";
import { HttpError, forbidden, notFound, parse } from "../lib/errors.js";
import { slugify } from "../lib/slug.js";
import { requireMember } from "../lib/tenancy.js";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type WsParams = { workspaceId: string };

export async function workspaceRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;

  app.get("/api/me", async (req) => {
    const rows = await db
      .select({ ws: workspaces, role: memberships.role })
      .from(memberships)
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(eq(memberships.userId, req.user.id))
      .orderBy(workspaces.createdAt);
    const list: WorkspaceDto[] = rows.map(({ ws, role }) => toWorkspaceDto(ws, role));
    return { user: req.user, workspaces: list };
  });

  app.post("/api/workspaces", async (req, reply) => {
    const input = parse(createWorkspaceInput, req.body);
    const ws = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(workspaces)
        .values({ name: input.name, slug: slugify(input.name) })
        .returning();
      await tx.insert(memberships).values({ workspaceId: created!.id, userId: req.user.id, role: "owner" });
      return created!;
    });
    reply.code(201);
    return toWorkspaceDto(ws, "owner");
  });

  app.get<{ Params: WsParams }>("/api/workspaces/:workspaceId/members", async (req) => {
    await requireMember(db, req.params.workspaceId, req.user.id);
    const rows = await db
      .select({ userId: user.id, name: user.name, email: user.email, role: memberships.role })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(eq(memberships.workspaceId, req.params.workspaceId))
      .orderBy(memberships.createdAt);
    return rows satisfies MemberDto[];
  });

  app.post<{ Params: WsParams }>("/api/workspaces/:workspaceId/invites", async (req, reply) => {
    const ctx = await requireMember(db, req.params.workspaceId, req.user.id, ["owner", "admin"]);
    const input = parse(createInviteInput, req.body);
    if (input.role === "admin" && ctx.role !== "owner") throw forbidden("Only owners can invite admins");

    if (billableRoles.includes(input.role)) {
      const used = await billableSeatsUsed(db, ctx.workspaceId, input.email);
      if (used >= planLimits[ctx.plan].members) {
        throw new HttpError(
          402,
          `Your ${ctx.plan} plan includes ${planLimits[ctx.plan].members} members. Upgrade, or invite them as a free guest.`,
          "plan_limit",
        );
      }
    }

    const alreadyMember = await db
      .select({ id: user.id })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(and(eq(memberships.workspaceId, ctx.workspaceId), eq(user.email, input.email)))
      .limit(1);
    if (alreadyMember.length) throw new HttpError(409, "That person is already a member", "conflict");

    const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    const [inv] = await db
      .insert(invites)
      .values({ workspaceId: ctx.workspaceId, email: input.email, role: input.role, token, invitedBy: req.user.id, expiresAt })
      .onConflictDoUpdate({
        target: [invites.workspaceId, invites.email],
        set: { role: input.role, token, expiresAt, acceptedAt: null, invitedBy: req.user.id },
      })
      .returning();

    // TODO(week 5): send the invite email through the job queue + Resend.
    req.log.info({ email: inv!.email, token }, "invite created");
    reply.code(201);
    return {
      id: inv!.id,
      email: inv!.email,
      role: inv!.role,
      token: inv!.token,
      expiresAt: inv!.expiresAt.toISOString(),
    } satisfies InviteDto;
  });

  app.post<{ Params: { token: string } }>("/api/invites/:token/accept", async (req) => {
    const [inv] = await db
      .select()
      .from(invites)
      .where(and(eq(invites.token, req.params.token), isNull(invites.acceptedAt), gt(invites.expiresAt, new Date())))
      .limit(1);
    if (!inv) throw notFound("Invite not found or expired");
    if (inv.email !== req.user.email.toLowerCase()) {
      throw forbidden(`This invite was sent to ${inv.email}. Sign in with that email to accept it.`);
    }
    await db.transaction(async (tx) => {
      await tx
        .insert(memberships)
        .values({ workspaceId: inv.workspaceId, userId: req.user.id, role: inv.role })
        .onConflictDoNothing();
      await tx.update(invites).set({ acceptedAt: new Date() }).where(eq(invites.id, inv.id));
    });
    return { workspaceId: inv.workspaceId };
  });

  // ---- Projects (minimal; full CRUD lands in week 2) ----------------------

  app.get<{ Params: WsParams }>("/api/workspaces/:workspaceId/projects", async (req) => {
    const ctx = await requireMember(db, req.params.workspaceId, req.user.id);
    return db
      .select()
      .from(projects)
      .where(and(eq(projects.workspaceId, ctx.workspaceId), isNull(projects.archivedAt)))
      .orderBy(projects.createdAt);
  });

  app.post<{ Params: WsParams }>("/api/workspaces/:workspaceId/projects", async (req, reply) => {
    const ctx = await requireMember(db, req.params.workspaceId, req.user.id, ["owner", "admin", "member"]);
    const input = parse(createProjectInput, req.body);
    const cap = planLimits[ctx.plan].activeProjects;
    if (cap !== null) {
      const [row] = await db
        .select({ n: count() })
        .from(projects)
        .where(and(eq(projects.workspaceId, ctx.workspaceId), isNull(projects.archivedAt)));
      if ((row?.n ?? 0) >= cap) {
        throw new HttpError(402, `The ${ctx.plan} plan includes ${cap} active projects. Upgrade or archive one.`, "plan_limit");
      }
    }
    const [created] = await db
      .insert(projects)
      .values({ workspaceId: ctx.workspaceId, name: input.name, description: input.description, createdBy: req.user.id })
      .returning();
    reply.code(201);
    return created;
  });
}

async function billableSeatsUsed(db: Db, workspaceId: string, excludeInviteEmail: string): Promise<number> {
  const [members] = await db
    .select({ n: count() })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), inArray(memberships.role, [...billableRoles])));
  // Pending billable invites reserve a seat so a full plan can't be exceeded by inviting fast.
  const [pending] = await db
    .select({ n: count() })
    .from(invites)
    .where(
      and(
        eq(invites.workspaceId, workspaceId),
        isNull(invites.acceptedAt),
        gt(invites.expiresAt, new Date()),
        inArray(invites.role, [...billableRoles]),
        ne(invites.email, excludeInviteEmail),
      ),
    );
  return (members?.n ?? 0) + (pending?.n ?? 0);
}

function toWorkspaceDto(ws: typeof workspaces.$inferSelect, role: WorkspaceDto["role"]): WorkspaceDto {
  return { id: ws.id, name: ws.name, slug: ws.slug, plan: ws.plan, role, createdAt: ws.createdAt.toISOString() };
}
