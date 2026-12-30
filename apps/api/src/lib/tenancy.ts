import { and, eq } from "drizzle-orm";
import type { Role } from "@crewline/shared";
import type { Db } from "../db/client.js";
import { memberships, workspaces } from "../db/schema.js";
import { forbidden, notFound } from "./errors.js";

/**
 * Every workspace-scoped route goes through this. A non-member gets 404 (not 403)
 * so workspace ids can't be probed for existence.
 */
export async function requireMember(
  db: Db,
  workspaceId: string,
  userId: string,
  allowed?: readonly Role[],
) {
  const [row] = await db
    .select({ role: memberships.role, plan: workspaces.plan })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  if (!row) throw notFound("Workspace not found");
  if (allowed && !allowed.includes(row.role)) throw forbidden("Your role can't do that");
  return { workspaceId, userId, role: row.role, plan: row.plan };
}

export type WorkspaceCtx = Awaited<ReturnType<typeof requireMember>>;
