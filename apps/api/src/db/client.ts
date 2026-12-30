import { fileURLToPath } from "node:url";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { Env } from "../config.js";
import * as schema from "./schema.js";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

/**
 * Opens the database and applies pending migrations.
 * Uses node-postgres when DATABASE_URL is set, otherwise embedded PGlite.
 */
export async function openDb(env: Env): Promise<{ db: Db; close: () => Promise<void> }> {
  if (env.DATABASE_URL) {
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pg = await import("pg");
    const pool = new pg.default.Pool({ connectionString: env.DATABASE_URL });
    const db = drizzle(pool, { schema });
    // Several API instances can start at once (deploys, scaling). Hold an advisory lock so
    // only one of them applies migrations; the others wait, then find nothing to do.
    const lock = await pool.connect();
    try {
      await lock.query("select pg_advisory_lock(hashtext('crewline:migrations'))");
      await migrate(db, { migrationsFolder });
    } finally {
      await lock.query("select pg_advisory_unlock(hashtext('crewline:migrations'))").catch(() => {});
      lock.release();
    }
    return { db: db as unknown as Db, close: () => pool.end() };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const client = new PGlite(env.PGLITE_DIR);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return { db: db as unknown as Db, close: () => client.close() };
}
