import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { loadEnv } from "../src/config.js";
import type { Db } from "../src/db/client.js";
import { memoryMailer } from "../src/lib/mailer.js";

export type TestApp = Awaited<ReturnType<typeof testApp>>;

/** Fresh app + in-memory database. TXT records for domain checks come from `dns`. */
export async function testApp() {
  const env = loadEnv({
    NODE_ENV: "test",
    PGLITE_DIR: "memory://",
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    DOMAIN_VERIFY_MODE: "dns",
  });
  const mailer = memoryMailer();
  const dns = new Map<string, string[]>();
  const { app, db } = await buildApp(env, { mailer, resolveTxt: async (d) => dns.get(d) ?? [] });
  return { app, db, mailer, dns };
}

const cookieHeader = (setCookie: string | string[] | undefined) =>
  (Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : []).map((c) => c.split(";")[0]).join("; ");

/** Signs up without verifying the email. */
export async function signUpUnverified(t: TestApp, email: string) {
  const res = await t.app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    headers: { origin: "http://localhost:5173" },
    payload: { email, password: "correct-horse-battery", name: email.split("@")[0] },
  });
  if (res.statusCode !== 200) throw new Error(`sign-up failed ${res.statusCode}: ${res.body}`);
  return res;
}

/** Signs up, clicks the verification link, and returns a client for that user. */
export async function signUp(t: TestApp, email: string) {
  await signUpUnverified(t, email);
  const mail = [...t.mailer.outbox].reverse().find((m) => m.to === email);
  const link = mail?.text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error(`no verification email for ${email}`);
  const u = new URL(link);
  const res = await t.app.inject({ method: "GET", url: u.pathname + u.search });
  const cookie = cookieHeader(res.headers["set-cookie"]);
  if (!cookie) throw new Error(`verification did not sign in: ${res.statusCode} ${res.body}`);
  return client(t.app, cookie);
}

export function client(app: FastifyInstance, cookie: string) {
  const call = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
    app.inject({ method, url, headers: { cookie }, ...(payload !== undefined ? { payload: payload as object } : {}) });
  return {
    get: (url: string) => call("GET", url),
    post: (url: string, body: unknown = {}) => call("POST", url, body),
    patch: (url: string, body: unknown) => call("PATCH", url, body),
    del: (url: string) => call("DELETE", url),
  };
}
export type Client = ReturnType<typeof client>;

/** Creates an org for an already-signed-up user and returns its id. */
export async function createOrg(c: Client, name: string) {
  const res = await c.post("/api/orgs", { name });
  if (res.statusCode !== 201) throw new Error(`create org failed ${res.statusCode}: ${res.body}`);
  return res.json().id as string;
}

/** Adds and verifies a domain for the caller's org via a fake TXT record. */
export async function verifyDomain(t: TestApp, admin: Client, domain: string) {
  const existing = (await admin.get("/api/org/domains")).json() as { id: string; domain: string; txtRecord: string }[];
  const d = existing.find((x) => x.domain === domain) ?? (await admin.post("/api/org/domains", { domain })).json();
  t.dns.set(domain, [d.txtRecord]);
  const res = await admin.post(`/api/org/domains/${d.id}/verify`);
  if (res.statusCode !== 200) throw new Error(`verify failed ${res.statusCode}: ${res.body}`);
}

/** Invites an email and accepts the invite as that (new) user. */
export async function inviteAndJoin(t: TestApp, admin: Client, email: string, role = "member") {
  const inv = await admin.post("/api/org/invites", { email, role });
  if (inv.statusCode !== 201) throw new Error(`invite failed ${inv.statusCode}: ${inv.body}`);
  const c = await signUp(t, email);
  const acc = await c.post(`/api/invites/${inv.json().token}/accept`);
  if (acc.statusCode !== 200) throw new Error(`accept failed ${acc.statusCode}: ${acc.body}`);
  return c;
}

export type { Db };
