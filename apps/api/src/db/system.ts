/*
 * Owner-role queries that bypass RLS. Keep this file small: each function answers
 * one narrow question that has to be asked before an org context exists (e.g.
 * "which org does this invite token belong to?"). Never return tenant data from here
 * beyond what the caller needs to then switch into withOrg().
 */
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { OrgRole } from "@crewline/shared";
import { HttpError } from "../lib/errors.js";
import type { Db } from "./client.js";
import {
  auditLogs,
  invites,
  joinRequests,
  orgDomains,
  orgMembers,
  organizations,
  session,
  user,
  waitlist,
} from "./schema.js";

/** The org binding for a signed-in user: their org (if any) and role (if still active). */
export async function loadBinding(db: Db, userId: string) {
  const [row] = await db
    .select({ orgId: user.organizationId, role: orgMembers.role, emailVerified: user.emailVerified })
    .from(user)
    .leftJoin(orgMembers, eq(orgMembers.userId, user.id))
    .where(eq(user.id, userId))
    .limit(1);
  return row ?? null;
}

/** Which org (if any) has verified this domain. */
export async function orgForVerifiedDomain(db: Db, domain: string) {
  const [row] = await db
    .select({ id: organizations.id, name: organizations.name })
    .from(orgDomains)
    .innerJoin(organizations, eq(organizations.id, orgDomains.organizationId))
    .where(and(eq(orgDomains.domain, domain), isNotNull(orgDomains.verifiedAt)))
    .limit(1);
  return row ?? null;
}

/** Which org an existing account belongs to, by email. */
export async function orgOfEmail(db: Db, email: string) {
  const [row] = await db
    .select({ orgId: user.organizationId })
    .from(user)
    .where(eq(user.email, email))
    .limit(1);
  return row ? { exists: true, orgId: row.orgId } : { exists: false, orgId: null };
}

export async function inviteByToken(db: Db, token: string) {
  const [row] = await db
    .select({ id: invites.id, orgId: invites.organizationId })
    .from(invites)
    .where(and(eq(invites.token, token), isNull(invites.acceptedAt)))
    .limit(1);
  return row ?? null;
}

export async function joinRequestOfUser(db: Db, userId: string) {
  const [row] = await db
    .select({ status: joinRequests.status, orgName: organizations.name })
    .from(joinRequests)
    .innerJoin(organizations, eq(organizations.id, joinRequests.organizationId))
    .where(eq(joinRequests.userId, userId))
    .limit(1);
  return row ?? null;
}

/** Signs a removed user out everywhere. */
export async function revokeSessions(db: Db, userId: string) {
  await db.delete(session).where(eq(session.userId, userId));
}

export type AuditEvent = {
  orgId: string | null;
  actorUserId: string | null;
  action: string;
  target?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
};

/** Append to the audit log. app_user cannot write it directly; nobody can update or delete it. */
export async function audit(db: Db, e: AuditEvent) {
  await db.insert(auditLogs).values({
    organizationId: e.orgId,
    actorUserId: e.actorUserId,
    action: e.action,
    target: e.target ?? null,
    ipAddress: e.ipAddress ?? null,
    metadata: e.metadata ?? null,
  });
}

/**
 * Binds an approved join requester to the org. Their user row isn't writable by the org
 * under RLS (they aren't in it yet), so this runs as owner, scoped to one user with no org.
 */
export async function bindUserToOrg(db: Db, userId: string, orgId: string, role: OrgRole) {
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(user)
      .set({ organizationId: orgId })
      .where(and(eq(user.id, userId), isNull(user.organizationId)))
      .returning({ id: user.id });
    if (!updated.length) throw new HttpError(409, "That person already belongs to an organization", "conflict");
    await tx.insert(orgMembers).values({ organizationId: orgId, userId, role });
  });
}

// ---- Waitlist (platform-owned, no org) -------------------------------------

export async function addToWaitlist(db: Db, row: typeof waitlist.$inferInsert) {
  await db.insert(waitlist).values(row).onConflictDoNothing({ target: waitlist.email });
}

export async function listWaitlist(db: Db) {
  return db.select().from(waitlist).orderBy(waitlist.createdAt);
}
