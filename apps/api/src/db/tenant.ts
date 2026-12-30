import { sql } from "drizzle-orm";
import type { Db } from "./client.js";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type TenantCtx = { orgId: string; userId: string };

/**
 * Runs fn in a transaction as the restricted `app_user` role, with the org and user
 * bound to the transaction. Postgres RLS then limits every query to that org,
 * whether or not the query itself filters by organization_id.
 *
 * All org-scoped data access in route handlers must go through this.
 */
export async function withOrg<T>(db: Db, ctx: TenantCtx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role app_user`);
    await tx.execute(
      sql`select set_config('app.org_id', ${ctx.orgId}, true), set_config('app.user_id', ${ctx.userId}, true)`,
    );
    return fn(tx);
  });
}
