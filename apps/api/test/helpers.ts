import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { loadEnv } from "../src/config.js";

export async function testApp() {
  const env = loadEnv({
    NODE_ENV: "test",
    PGLITE_DIR: "memory://",
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
  });
  return buildApp(env);
}

/** Signs up a user and returns a cookie header for later requests. */
export async function signUp(app: FastifyInstance, email: string, name = email.split("@")[0]!) {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    headers: { origin: "http://localhost:5173" },
    payload: { email, password: "correct-horse-battery", name },
  });
  if (res.statusCode !== 200) throw new Error(`sign-up failed ${res.statusCode}: ${res.body}`);
  const setCookie = res.headers["set-cookie"];
  const cookies = (Array.isArray(setCookie) ? setCookie : [setCookie ?? ""]).map((c) => c.split(";")[0]);
  return { cookie: cookies.join("; ") };
}

export function as(app: FastifyInstance, cookie: string) {
  const call = (method: "GET" | "POST", url: string, payload?: unknown) =>
    app.inject({ method, url, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
  return { get: (url: string) => call("GET", url), post: (url: string, body: unknown = {}) => call("POST", url, body) };
}
