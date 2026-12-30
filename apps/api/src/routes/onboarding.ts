import { and, eq, gt, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  createOrgInput,
  emailDomain,
  personalEmailDomains,
  type MeDto,
  type OrgDto,
} from "@crewline/shared";
import type { Db } from "../db/client.js";
import { invites, joinRequests, orgDomains, orgMembers, organizations, user } from "../db/schema.js";
import { audit, inviteByToken, joinRequestOfUser, orgForVerifiedDomain } from "../db/system.js";
import { withOrg } from "../db/tenant.js";
import { clientIp } from "../lib/access.js";
import { HttpError, forbidden, notFound, parse } from "../lib/errors.js";
import { slugify } from "../lib/slug.js";

/** Routes for a signed-in user who may not belong to an org yet. */
export async function onboardingRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts;

  app.get("/api/me", async (req): Promise<MeDto> => {
    const { orgId, role } = req.binding;
    const u = req.user;
    let org: OrgDto | null = null;
    if (orgId && role) {
      const [row] = await withOrg(db, { orgId, userId: u.id }, (tx) =>
        tx.select().from(organizations).where(eq(organizations.id, orgId)).limit(1),
      );
      if (row) org = { id: row.id, name: row.name, slug: row.slug, plan: row.plan, role };
    }
    let joinableOrg: MeDto["joinableOrg"] = null;
    let pendingJoinRequest: MeDto["pendingJoinRequest"] = null;
    if (!orgId) {
      joinableOrg = await orgForVerifiedDomain(db, emailDomain(u.email));
      const jr = await joinRequestOfUser(db, u.id);
      if (jr && jr.status !== "approved") pendingJoinRequest = { orgName: jr.orgName, status: jr.status };
    }
    return {
      user: { id: u.id, name: u.name, email: u.email, emailVerified: u.emailVerified },
      org,
      joinableOrg,
      pendingJoinRequest,
      deactivated: Boolean(orgId && !role),
    };
  });

  app.post("/api/orgs", async (req, reply) => {
    const input = parse(createOrgInput, req.body);
    if (req.binding.orgId) throw new HttpError(409, "You already belong to an organization", "conflict");
    const domain = emailDomain(req.user.email);
    const existing = await orgForVerifiedDomain(db, domain);
    if (existing) {
      throw new HttpError(
        409,
        `${existing.name} already uses Crewline for @${domain}. Ask to join it instead.`,
        "domain_taken",
      );
    }

    const orgId = crypto.randomUUID();
    const ctx = { orgId, userId: req.user.id };
    const org = await withOrg(db, ctx, async (tx) => {
      const [created] = await tx
        .insert(organizations)
        .values({ id: orgId, name: input.name, slug: slugify(input.name) })
        .returning();
      await tx.update(user).set({ organizationId: orgId }).where(eq(user.id, req.user.id));
      await tx.insert(orgMembers).values({ organizationId: orgId, userId: req.user.id, role: "admin" });
      // Suggest the founder's company domain; it still has to be verified before it's enforced.
      if (!personalEmailDomains.has(domain)) {
        await tx
          .insert(orgDomains)
          .values({ organizationId: orgId, domain, verificationToken: crypto.randomUUID() });
      }
      return created!;
    });
    await audit(db, { orgId, actorUserId: req.user.id, action: "org.created", target: org.name, ipAddress: clientIp(req) });
    reply.code(201);
    return { id: org.id, name: org.name, slug: org.slug, plan: org.plan, role: "admin" } satisfies OrgDto;
  });

  app.post<{ Params: { token: string } }>("/api/invites/:token/accept", async (req) => {
    if (req.binding.orgId) throw new HttpError(409, "You already belong to an organization", "conflict");
    const found = await inviteByToken(db, req.params.token);
    if (!found) throw notFound("Invite not found or expired");
    const ctx = { orgId: found.orgId, userId: req.user.id };

    await withOrg(db, ctx, async (tx) => {
      const [inv] = await tx
        .select()
        .from(invites)
        .where(and(eq(invites.id, found.id), isNull(invites.acceptedAt), gt(invites.expiresAt, new Date())))
        .limit(1);
      if (!inv) throw notFound("Invite not found or expired");
      if (inv.email !== req.user.email.toLowerCase()) {
        throw forbidden(`This invite was sent to ${inv.email}. Sign in with that email to accept it.`);
      }
      await tx.update(user).set({ organizationId: ctx.orgId }).where(eq(user.id, req.user.id));
      await tx.insert(orgMembers).values({ organizationId: ctx.orgId, userId: req.user.id, role: inv.role });
      await tx.update(invites).set({ acceptedAt: new Date() }).where(eq(invites.id, inv.id));
    });
    await audit(db, { orgId: ctx.orgId, actorUserId: req.user.id, action: "org.invite_accepted", ipAddress: clientIp(req) });
    return { orgId: ctx.orgId };
  });

  app.post("/api/join-requests", async (req, reply) => {
    if (req.binding.orgId) throw new HttpError(409, "You already belong to an organization", "conflict");
    const org = await orgForVerifiedDomain(db, emailDomain(req.user.email));
    if (!org) throw notFound("No organization has verified your email domain");
    const ctx = { orgId: org.id, userId: req.user.id };
    await withOrg(db, ctx, (tx) =>
      tx
        .insert(joinRequests)
        .values({ organizationId: org.id, userId: req.user.id })
        .onConflictDoNothing(),
    );
    await audit(db, { orgId: org.id, actorUserId: req.user.id, action: "org.join_requested", ipAddress: clientIp(req) });
    reply.code(201);
    return { orgName: org.name, status: "pending" };
  });

}
