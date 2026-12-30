import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import type { Env } from "./config.js";
import type { Db } from "./db/client.js";
import * as schema from "./db/schema.js";

export function createAuth(db: Db, env: Env) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.API_URL,
    basePath: "/api/auth",
    trustedOrigins: [env.WEB_URL],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      // Email verification is turned on in week 5 when Resend is wired up.
      requireEmailVerification: false,
    },
    // Google OAuth + magic link are added once the email/OAuth credentials exist.
  });
}

export type Auth = ReturnType<typeof createAuth>;
