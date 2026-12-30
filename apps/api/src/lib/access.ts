import type { FastifyRequest } from "fastify";
import type { OrgRole } from "@crewline/shared";
import type { Db } from "../db/client.js";
import { audit } from "../db/system.js";
import type { TenantCtx } from "../db/tenant.js";
import { HttpError, forbidden, notFound } from "./errors.js";

export type OrgCtx = TenantCtx & { role: OrgRole };

/** The caller's org context. Users without an org (or removed from one) are refused. */
export function requireOrg(req: FastifyRequest, roles?: readonly OrgRole[]): OrgCtx {
  const b = req.binding;
  if (!b.orgId) throw new HttpError(403, "Create or join an organization first", "no_org");
  if (!b.role) throw new HttpError(403, "Your access to this organization was removed", "deactivated");
  if (roles && !roles.includes(b.role)) throw forbidden("Your role can't do that");
  return { orgId: b.orgId, userId: req.user.id, role: b.role };
}

export const clientIp = (req: FastifyRequest) => req.ip ?? null;

/**
 * Returned when a resource id isn't visible to the caller. Under RLS a resource in
 * another org is indistinguishable from one that doesn't exist, so both get 404 and
 * both are logged as a denied access attempt (REQ-AUD-01).
 */
export async function deniedNotFound(db: Db, req: FastifyRequest, ctx: OrgCtx, kind: string, id: string) {
  await audit(db, {
    orgId: ctx.orgId,
    actorUserId: ctx.userId,
    action: "security.access_denied",
    target: `${kind}:${id}`,
    ipAddress: clientIp(req),
    metadata: { method: req.method, url: req.url },
  });
  return notFound(`${kind[0]!.toUpperCase()}${kind.slice(1)} not found`);
}
