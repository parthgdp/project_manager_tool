import { and, count, desc, eq, gt, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  addDomainInput,
  approveJoinInput,
  billableOrgRoles,
  createInviteInput,
  emailDomain,
  planLimits,
  updateMemberInput,
  type AuditDto,
  type DomainDto,
  type InviteDto,
  type JoinRequestDto,
  type OrgMemberDto,
  type OrgRole,
  type Plan,
} from "@crewline/shared";
import type { Env } from "../config.js";
import type { Db } from "../db/client.js";
import {
  auditLogs,
  invites,
  joinRequests,
  orgDomains,
  orgMembers,
  organizations,
  user,
  workspaceMembers,
} from "../db/schema.js";
import { audit, bindUserToOrg, orgForVerifiedDomain, orgOfEmail, revokeSessions } from "../db/system.js";
import { withOrg, type Tx } from "../db/tenant.js";
import { clientIp, deniedNotFound, requireOrg } from "../lib/access.js";
import { txtRecordFor, type TxtResolver } from "../lib/domains.js";
import { HttpError, parse } from "../lib/errors.js";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EXTERNAL_BLOCKED = "External sharing is prohibited";

export async function orgRoutes(app: FastifyInstance, opts: { db: Db; env: Env; resolveTxt: TxtResolver }) {
  const { db, env, resolveTxt } = opts;
  const adminOnly = ["admin"] as const;

  // ---- Members -----------------------------------------------------------

  app.get("/api/org/members", async (req): Promise<OrgMemberDto[]> => {
    const ctx = requireOrg(req);
    return withOrg(db, ctx, (tx) =>
      tx
        .select({ userId: user.id, name: user.name, email: user.email, role: orgMembers.role })
        .from(orgMembers)
        .innerJoin(user, eq(user.id, orgMembers.userId))
        .orderBy(orgMembers.createdAt),
    );
  });

  app.patch<{ Params: { userId: string } }>("/api/org/members/:userId", async (req) => {
    const ctx = requireOrg(req, adminOnly);
    const { role } = parse(updateMemberInput, req.body);
    const before = await withOrg(db, ctx, async (tx) => {
      const [m] = await tx.select().from(orgMembers).where(eq(orgMembers.userId, req.params.userId)).limit(1);
      if (!m) return null;
      if (m.role === "admin" && role !== "admin") await assertNotLastAdmin(tx);
      if (!billableOrgRoles.includes(m.role) && billableOrgRoles.includes(role)) {
        await assertSeat(tx, ctx.orgId, null);
      }
      await tx.update(orgMembers).set({ role }).where(eq(orgMembers.userId, req.params.userId));
      return m.role;
    });
    if (!before) throw await deniedNotFound(db, req, ctx, "member", req.params.userId);
    await audit(db, {
      orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.member_role_changed",
      target: req.params.userId, ipAddress: clientIp(req), metadata: { from: before, to: role },
    });
    return { userId: req.params.userId, role };
  });

  /** De-provision: removes access everywhere in the org and signs the user out. */
  app.delete<{ Params: { userId: string } }>("/api/org/members/:userId", async (req, reply) => {
    const ctx = requireOrg(req, adminOnly);
    if (req.params.userId === ctx.userId) throw new HttpError(400, "You can't remove yourself", "invalid_input");
    const removed = await withOrg(db, ctx, async (tx) => {
      const [m] = await tx.select().from(orgMembers).where(eq(orgMembers.userId, req.params.userId)).limit(1);
      if (!m) return false;
      if (m.role === "admin") await assertNotLastAdmin(tx);
      await tx.delete(workspaceMembers).where(eq(workspaceMembers.userId, req.params.userId));
      await tx.delete(orgMembers).where(eq(orgMembers.userId, req.params.userId));
      return true;
    });
    if (!removed) throw await deniedNotFound(db, req, ctx, "member", req.params.userId);
    await revokeSessions(db, req.params.userId);
    await audit(db, { orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.member_removed", target: req.params.userId, ipAddress: clientIp(req) });
    return reply.code(204).send();
  });

  // ---- Invites -----------------------------------------------------------

  app.get("/api/org/invites", async (req) => {
    const ctx = requireOrg(req, adminOnly);
    return withOrg(db, ctx, (tx) =>
      tx
        .select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt })
        .from(invites)
        .where(and(isNull(invites.acceptedAt), gt(invites.expiresAt, new Date())))
        .orderBy(desc(invites.createdAt)),
    );
  });

  app.post("/api/org/invites", async (req, reply) => {
    const ctx = requireOrg(req, adminOnly);
    const input = parse(createInviteInput, req.body);
    const domain = emailDomain(input.email);

    // REQ-AUTH-01 / REQ-SHR-01: only people inside the company can be invited.
    const verified = await withOrg(db, ctx, (tx) =>
      tx.select({ domain: orgDomains.domain }).from(orgDomains).where(isNotNull(orgDomains.verifiedAt)),
    );
    let blockedReason: string | null = null;
    if (verified.length > 0) {
      if (!verified.some((d) => d.domain === domain)) blockedReason = "domain_not_allowed";
    } else {
      const owner = await orgForVerifiedDomain(db, domain);
      if (owner && owner.id !== ctx.orgId) blockedReason = "domain_owned_by_other_org";
    }
    const existing = await orgOfEmail(db, input.email);
    if (!blockedReason && existing.orgId && existing.orgId !== ctx.orgId) blockedReason = "user_in_other_org";
    if (blockedReason) {
      await audit(db, {
        orgId: ctx.orgId, actorUserId: ctx.userId, action: "security.external_invite_blocked",
        target: input.email, ipAddress: clientIp(req), metadata: { reason: blockedReason },
      });
      throw new HttpError(403, EXTERNAL_BLOCKED, "external_blocked");
    }
    if (existing.orgId === ctx.orgId) throw new HttpError(409, "That person is already in your organization", "conflict");

    const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
    const inv = await withOrg(db, ctx, async (tx) => {
      if (billableOrgRoles.includes(input.role)) await assertSeat(tx, ctx.orgId, input.email);
      const [row] = await tx
        .insert(invites)
        .values({ organizationId: ctx.orgId, email: input.email, role: input.role, token, invitedBy: ctx.userId, expiresAt })
        .onConflictDoUpdate({
          target: [invites.organizationId, invites.email],
          set: { role: input.role, token, expiresAt, acceptedAt: null, invitedBy: ctx.userId },
        })
        .returning();
      return row!;
    });
    await audit(db, {
      orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.member_invited",
      target: inv.email, ipAddress: clientIp(req), metadata: { role: inv.role },
    });
    // TODO(week 5): email the invite. For now the admin shares the link.
    req.log.info({ email: inv.email, token }, "invite created");
    reply.code(201);
    return { id: inv.id, email: inv.email, role: inv.role, token: inv.token, expiresAt: inv.expiresAt.toISOString() } satisfies InviteDto;
  });

  // ---- Domains -----------------------------------------------------------

  const toDomainDto = (d: typeof orgDomains.$inferSelect): DomainDto => ({
    id: d.id, domain: d.domain, verified: d.verifiedAt !== null, txtRecord: txtRecordFor(d.verificationToken),
  });

  app.get("/api/org/domains", async (req) => {
    const ctx = requireOrg(req, adminOnly);
    const rows = await withOrg(db, ctx, (tx) => tx.select().from(orgDomains).orderBy(orgDomains.createdAt));
    return rows.map(toDomainDto);
  });

  app.post("/api/org/domains", async (req, reply) => {
    const ctx = requireOrg(req, adminOnly);
    const { domain } = parse(addDomainInput, req.body);
    const owner = await orgForVerifiedDomain(db, domain);
    if (owner && owner.id !== ctx.orgId) throw new HttpError(409, "Another organization has already verified that domain", "domain_taken");
    const [row] = await withOrg(db, ctx, (tx) =>
      tx
        .insert(orgDomains)
        .values({ organizationId: ctx.orgId, domain, verificationToken: crypto.randomUUID() })
        .onConflictDoUpdate({ target: [orgDomains.organizationId, orgDomains.domain], set: { domain } })
        .returning(),
    );
    await audit(db, { orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.domain_added", target: domain, ipAddress: clientIp(req) });
    reply.code(201);
    return toDomainDto(row!);
  });

  app.post<{ Params: { id: string } }>("/api/org/domains/:id/verify", async (req) => {
    const ctx = requireOrg(req, adminOnly);
    const [d] = await withOrg(db, ctx, (tx) => tx.select().from(orgDomains).where(eq(orgDomains.id, req.params.id)).limit(1));
    if (!d) throw await deniedNotFound(db, req, ctx, "domain", req.params.id);
    if (d.verifiedAt) return toDomainDto(d);

    const ok =
      env.DOMAIN_VERIFY_MODE === "auto" || (await resolveTxt(d.domain)).includes(txtRecordFor(d.verificationToken));
    if (!ok) {
      await audit(db, { orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.domain_verify_failed", target: d.domain, ipAddress: clientIp(req) });
      throw new HttpError(422, `TXT record not found on ${d.domain}. DNS changes can take a few minutes.`, "not_verified");
    }
    try {
      const [row] = await withOrg(db, ctx, (tx) =>
        tx.update(orgDomains).set({ verifiedAt: new Date() }).where(eq(orgDomains.id, d.id)).returning(),
      );
      await audit(db, { orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.domain_verified", target: d.domain, ipAddress: clientIp(req) });
      return toDomainDto(row!);
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "Another organization has already verified that domain", "domain_taken");
      throw err;
    }
  });

  app.delete<{ Params: { id: string } }>("/api/org/domains/:id", async (req, reply) => {
    const ctx = requireOrg(req, adminOnly);
    const [d] = await withOrg(db, ctx, (tx) => tx.delete(orgDomains).where(eq(orgDomains.id, req.params.id)).returning());
    if (!d) throw await deniedNotFound(db, req, ctx, "domain", req.params.id);
    await audit(db, { orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.domain_removed", target: d.domain, ipAddress: clientIp(req) });
    return reply.code(204).send();
  });

  // ---- Join requests -----------------------------------------------------

  app.get("/api/org/join-requests", async (req): Promise<JoinRequestDto[]> => {
    const ctx = requireOrg(req, adminOnly);
    const rows = await withOrg(db, ctx, (tx) =>
      tx
        .select({ id: joinRequests.id, userId: user.id, name: user.name, email: user.email, status: joinRequests.status, createdAt: joinRequests.createdAt })
        .from(joinRequests)
        .innerJoin(user, eq(user.id, joinRequests.userId))
        .where(eq(joinRequests.status, "pending"))
        .orderBy(joinRequests.createdAt),
    );
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  });

  app.post<{ Params: { id: string } }>("/api/org/join-requests/:id/approve", async (req) => {
    const ctx = requireOrg(req, adminOnly);
    const { role } = parse(approveJoinInput, req.body ?? {});
    const userId = await withOrg(db, ctx, async (tx) => {
      const [jr] = await tx
        .select()
        .from(joinRequests)
        .where(and(eq(joinRequests.id, req.params.id), eq(joinRequests.status, "pending")))
        .limit(1);
      if (!jr) return null;
      if (billableOrgRoles.includes(role)) await assertSeat(tx, ctx.orgId, null);
      return jr.userId;
    });
    if (!userId) throw await deniedNotFound(db, req, ctx, "join request", req.params.id);
    // Binding the requester's user row needs the owner role (see bindUserToOrg).
    await bindUserToOrg(db, userId, ctx.orgId, role);
    await withOrg(db, ctx, (tx) =>
      tx.update(joinRequests).set({ status: "approved", decidedBy: ctx.userId }).where(eq(joinRequests.id, req.params.id)),
    );
    await audit(db, {
      orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.join_approved",
      target: userId, ipAddress: clientIp(req), metadata: { role },
    });
    return { userId, role };
  });

  app.post<{ Params: { id: string } }>("/api/org/join-requests/:id/reject", async (req) => {
    const ctx = requireOrg(req, adminOnly);
    const [jr] = await withOrg(db, ctx, (tx) =>
      tx
        .update(joinRequests)
        .set({ status: "rejected", decidedBy: ctx.userId })
        .where(and(eq(joinRequests.id, req.params.id), eq(joinRequests.status, "pending")))
        .returning(),
    );
    if (!jr) throw await deniedNotFound(db, req, ctx, "join request", req.params.id);
    await audit(db, { orgId: ctx.orgId, actorUserId: ctx.userId, action: "org.join_rejected", target: jr.userId, ipAddress: clientIp(req) });
    return { ok: true };
  });

  // ---- Audit log ---------------------------------------------------------

  app.get("/api/org/audit", async (req): Promise<AuditDto[]> => {
    const ctx = requireOrg(req, adminOnly);
    const rows = await withOrg(db, ctx, (tx) =>
      tx
        .select({ log: auditLogs, actorEmail: user.email })
        .from(auditLogs)
        .leftJoin(user, eq(user.id, auditLogs.actorUserId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(200),
    );
    return rows.map(({ log, actorEmail }) => ({
      id: log.id, action: log.action, actorUserId: log.actorUserId, actorEmail,
      ipAddress: log.ipAddress, target: log.target, metadata: log.metadata, createdAt: log.createdAt.toISOString(),
    }));
  });
}

// ---- Helpers ---------------------------------------------------------------

async function assertNotLastAdmin(tx: Tx) {
  const [row] = await tx.select({ n: count() }).from(orgMembers).where(eq(orgMembers.role, "admin"));
  if ((row?.n ?? 0) <= 1) throw new HttpError(400, "An organization needs at least one admin", "last_admin");
}

/** Throws 402 if adding one more paid seat would exceed the plan. Viewers are free. */
export async function assertSeat(tx: Tx, orgId: string, resendingTo: string | null) {
  const [org] = await tx.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId));
  const plan: Plan = org!.plan;
  const paid = [...billableOrgRoles] as OrgRole[];
  const [members] = await tx.select({ n: count() }).from(orgMembers).where(inArray(orgMembers.role, paid));
  const pendingFilters = [isNull(invites.acceptedAt), gt(invites.expiresAt, new Date()), inArray(invites.role, paid)];
  if (resendingTo) pendingFilters.push(ne(invites.email, resendingTo));
  const [pending] = await tx.select({ n: count() }).from(invites).where(and(...pendingFilters));
  const used = (members?.n ?? 0) + (pending?.n ?? 0);
  if (used >= planLimits[plan].members) {
    throw new HttpError(
      402,
      `Your ${plan} plan includes ${planLimits[plan].members} member seats. Upgrade, or add them as a free Viewer.`,
      "plan_limit",
    );
  }
}

function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err; e; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: string }).code === "23505") return true;
  }
  return false;
}
