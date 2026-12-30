import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(3001),
  /** Real Postgres (Neon/Supabase/etc). If unset, an embedded PGlite database is used. */
  DATABASE_URL: z.string().optional(),
  /** Where PGlite stores data. "memory://" keeps it in memory (tests). */
  PGLITE_DIR: z.string().default("./.pglite"),
  BETTER_AUTH_SECRET: z.string().min(32),
  /** Public URL of the API, used by better-auth for callbacks. */
  API_URL: z.string().url().default("http://localhost:3001"),
  /** Public URL of the web app (CORS + trusted origin). */
  WEB_URL: z.string().url().default("http://localhost:5173"),
  /** dns = real TXT-record check. auto = any domain verifies instantly (local dev only). */
  DOMAIN_VERIFY_MODE: z.enum(["dns", "auto"]).default("dns"),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment:\n  ${issues.join("\n  ")}`);
  }
  if (parsed.data.NODE_ENV === "production" && !parsed.data.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production");
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.DOMAIN_VERIFY_MODE !== "dns") {
    throw new Error("DOMAIN_VERIFY_MODE must be dns in production");
  }
  return parsed.data;
}
