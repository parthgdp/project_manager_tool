import { timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import type { OrgRole } from "@crewline/shared";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { fromNodeHeaders } from "better-auth/node";
import { createAuth, type Auth } from "./auth.js";
import type { Env } from "./config.js";
import { openDb, type Db } from "./db/client.js";
import { loadBinding } from "./db/system.js";
import { dnsTxtResolver, type TxtResolver } from "./lib/domains.js";
import { HttpError } from "./lib/errors.js";
import { consoleMailer, type Mailer } from "./lib/mailer.js";
import { onboardingRoutes } from "./routes/onboarding.js";
import { platformRoutes, publicRoutes, turnstileVerifier, type TurnstileVerifier } from "./routes/public.js";
import { orgRoutes } from "./routes/org.js";
import { workspaceRoutes } from "./routes/workspaces.js";

export type SessionUser = Auth["$Infer"]["Session"]["user"];

declare module "fastify" {
  interface FastifyRequest {
    user: SessionUser;
    /** The org this session is bound to (REQ-TEN-03). role is null if the user was removed. */
    binding: { orgId: string | null; role: OrgRole | null };
  }
}

export type AppDeps = { mailer?: Mailer; resolveTxt?: TxtResolver; verifyTurnstile?: TurnstileVerifier };

export async function buildApp(env: Env, deps: AppDeps = {}): Promise<{ app: FastifyInstance; db: Db }> {
  const { db, close } = await openDb(env);
  const auth = createAuth(db, env, deps.mailer ?? consoleMailer);

  const app = Fastify({
    logger: env.NODE_ENV === "test" ? false : { level: env.NODE_ENV === "production" ? "info" : "debug" },
    // Behind Fly + Cloudflare, req.ip comes from X-Forwarded-For (set by our Pages proxy).
    trustProxy: env.TRUST_PROXY,
  });
  app.addHook("onClose", close);

  // In production the API is only reachable through our Cloudflare proxy, which adds this header.
  // Without it, anyone could call the API directly and forge X-Forwarded-For (audit-log IPs).
  if (env.PROXY_SECRET) {
    const expected = Buffer.from(env.PROXY_SECRET);
    app.addHook("onRequest", async (req, reply) => {
      if (req.url === "/api/health") return;
      const got = Buffer.from(String(req.headers["x-proxy-secret"] ?? ""));
      if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
        return reply.code(403).send({ error: "Forbidden" });
      }
    });
  }

  await app.register(helmet);
  await app.register(cors, { origin: env.WEB_URL, credentials: true });
  await app.register(rateLimit, { max: env.NODE_ENV === "test" ? 10_000 : 300, timeWindow: "1 minute" });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: err.message, code: err.code });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: (err as Error).message });
    req.log.error(err);
    return reply.code(500).send({ error: "Something went wrong" });
  });

  app.get("/api/health", async () => ({ ok: true }));
  await app.register(publicRoutes, { db, verifyTurnstile: deps.verifyTurnstile ?? turnstileVerifier(env.TURNSTILE_SECRET_KEY) });

  // Better Auth handles everything under /api/auth/* (sign-up, sign-in, sessions).
  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    async handler(request, reply) {
      const url = new URL(request.url, env.API_URL);
      const body = request.body === undefined ? undefined : JSON.stringify(request.body);
      const response = await auth.handler(
        new Request(url, { method: request.method, headers: fromNodeHeaders(request.headers), body }),
      );
      reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) reply.header("set-cookie", cookies);
      return reply.send(response.body ? await response.text() : null);
    },
  });

  // Everything else under /api requires a signed-in user.
  await app.register(async (scope) => {
    scope.decorateRequest("user", null as unknown as SessionUser);
    scope.decorateRequest("binding", null as unknown as { orgId: string | null; role: OrgRole | null });
    scope.addHook("preHandler", async (req, reply) => {
      const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
      if (!session) return reply.code(401).send({ error: "Sign in required", code: "unauthenticated" });
      if (!session.user.emailVerified) {
        return reply.code(403).send({ error: "Verify your email first", code: "email_unverified" });
      }
      req.user = session.user;
      const b = await loadBinding(db, session.user.id);
      req.binding = { orgId: b?.orgId ?? null, role: b?.role ?? null };
    });
    await scope.register(onboardingRoutes, { db });
    await scope.register(orgRoutes, { db, env, resolveTxt: deps.resolveTxt ?? dnsTxtResolver });
    await scope.register(workspaceRoutes, { db });
    await scope.register(platformRoutes, { db, env });
  });

  return { app, db };
}
