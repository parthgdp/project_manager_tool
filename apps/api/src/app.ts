import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { fromNodeHeaders } from "better-auth/node";
import { createAuth, type Auth } from "./auth.js";
import type { Env } from "./config.js";
import { openDb, type Db } from "./db/client.js";
import { HttpError } from "./lib/errors.js";
import { workspaceRoutes } from "./routes/workspaces.js";

export type SessionUser = Auth["$Infer"]["Session"]["user"];

declare module "fastify" {
  interface FastifyRequest {
    user: SessionUser;
  }
}

export async function buildApp(env: Env): Promise<{ app: FastifyInstance; db: Db }> {
  const { db, close } = await openDb(env);
  const auth = createAuth(db, env);

  const app = Fastify({
    logger: env.NODE_ENV === "test" ? false : { level: env.NODE_ENV === "production" ? "info" : "debug" },
  });
  app.addHook("onClose", close);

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
    scope.addHook("preHandler", async (req, reply) => {
      const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
      if (!session) return reply.code(401).send({ error: "Sign in required", code: "unauthenticated" });
      req.user = session.user;
    });
    await scope.register(workspaceRoutes, { db });
  });

  return { app, db };
}
