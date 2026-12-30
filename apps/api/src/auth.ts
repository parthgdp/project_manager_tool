import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { PRODUCT_NAME } from "@crewline/shared";
import type { Env } from "./config.js";
import type { Db } from "./db/client.js";
import * as schema from "./db/schema.js";
import { audit, loadBinding, orgOfEmail } from "./db/system.js";
import type { Mailer } from "./lib/mailer.js";

export function createAuth(db: Db, env: Env, mailer: Mailer) {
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
      // Domain-based access is only safe if we know the person owns the address.
      requireEmailVerification: true,
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      async sendVerificationEmail({ user, url }) {
        await mailer.send({
          to: user.email,
          subject: `Verify your email for ${PRODUCT_NAME}`,
          text: `Hi ${user.name},\n\nConfirm your email address:\n${url}\n`,
        });
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (u) => {
            await audit(db, { orgId: null, actorUserId: u.id, action: "auth.sign_up", target: u.email });
          },
        },
      },
      session: {
        create: {
          after: async (s) => {
            const binding = await loadBinding(db, s.userId);
            await audit(db, {
              orgId: binding?.orgId ?? null,
              actorUserId: s.userId,
              action: "auth.sign_in",
              ipAddress: s.ipAddress ?? null,
            });
          },
        },
      },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-in/email") return;
        const returned = ctx.context.returned;
        if (returned instanceof Error) {
          const email = typeof ctx.body?.email === "string" ? ctx.body.email.toLowerCase() : null;
          await audit(db, {
            // Attribute failed sign-ins to the account's org so its admins can see them.
            orgId: email ? (await orgOfEmail(db, email)).orgId : null,
            actorUserId: null,
            action: "auth.sign_in_failed",
            target: email,
            ipAddress: ctx.request?.headers.get("x-forwarded-for") ?? null,
          });
        }
      }),
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
