import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createOrg,
  inviteAndJoin,
  signUp,
  signUpUnverified,
  testApp,
  verifyDomain,
  type Client,
  type TestApp,
} from "./helpers.js";

let t: TestApp;
let admin: Client; // ada@acme.com, admin of Acme
let openWs: string;

beforeAll(async () => {
  t = await testApp();
  admin = await signUp(t, "ada@acme.com");
  await createOrg(admin, "Acme");
  openWs = (await admin.post("/api/workspaces", { name: "Company" })).json().id;
});

afterAll(() => t.app.close());

describe("authentication", () => {
  it("rejects unauthenticated requests", async () => {
    expect((await t.app.inject({ method: "GET", url: "/api/me" })).statusCode).toBe(401);
  });

  it("does not sign anyone in until the email is verified", async () => {
    const res = await signUpUnverified(t, "unverified@acme.com");
    expect(res.headers["set-cookie"]).toBeFalsy();
    const signIn = await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: { origin: "http://localhost:5173" },
      payload: { email: "unverified@acme.com", password: "correct-horse-battery" },
    });
    expect(signIn.statusCode).toBe(403);
  });

  it("requires an org before any org data is reachable", async () => {
    const loner = await signUp(t, "loner@gmail.com");
    expect((await loner.get("/api/me")).json().org).toBeNull();
    expect((await loner.get("/api/workspaces")).statusCode).toBe(403);
  });
});

describe("company domains", () => {
  it("suggests the founder's domain but doesn't enforce it until verified", async () => {
    const [d] = (await admin.get("/api/org/domains")).json();
    expect(d).toMatchObject({ domain: "acme.com", verified: false });
    expect(d.txtRecord).toMatch(/^crewline-verification=/);
  });

  it("fails verification when the TXT record is missing", async () => {
    const [d] = (await admin.get("/api/org/domains")).json();
    expect((await admin.post(`/api/org/domains/${d.id}/verify`)).statusCode).toBe(422);
  });

  it("verifies with the TXT record, and then only allows that domain", async () => {
    await verifyDomain(t, admin, "acme.com");
    expect((await admin.post("/api/org/invites", { email: "x@acme.com" })).statusCode).toBe(201);
    expect((await admin.post("/api/org/invites", { email: "x@gmail.com" })).statusCode).toBe(403);
  });

  it("refuses personal email domains", async () => {
    expect((await admin.post("/api/org/domains", { domain: "gmail.com" })).statusCode).toBe(400);
  });

  it("lets only one org own a domain", async () => {
    const rival = await signUp(t, "rival@rival.io");
    await createOrg(rival, "Rival");
    expect((await rival.post("/api/org/domains", { domain: "acme.com" })).statusCode).toBe(409);
  });

  it("stops coworkers from creating a separate org for a claimed domain", async () => {
    const dup = await signUp(t, "dup@acme.com");
    const res = await dup.post("/api/orgs", { name: "Shadow Acme" });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("domain_taken");
  });
});

describe("join requests", () => {
  let carol: Client;

  it("lets a verified coworker ask to join, and an admin approve them as a Viewer", async () => {
    carol = await signUp(t, "carol@acme.com");
    const me = (await carol.get("/api/me")).json();
    expect(me.joinableOrg.name).toBe("Acme");
    expect((await carol.post("/api/join-requests")).statusCode).toBe(201);
    expect((await carol.get("/api/me")).json().pendingJoinRequest).toEqual({ orgName: "Acme", status: "pending" });

    const reqs = (await admin.get("/api/org/join-requests")).json();
    const mine = reqs.find((r: { email: string }) => r.email === "carol@acme.com");
    expect(mine).toBeTruthy();
    expect((await admin.post(`/api/org/join-requests/${mine.id}/approve`, { role: "viewer" })).statusCode).toBe(200);
    expect((await carol.get("/api/me")).json().org).toMatchObject({ name: "Acme", role: "viewer" });
  });

  it("gives Viewers read-only access", async () => {
    expect((await carol.get(`/api/workspaces/${openWs}/projects`)).statusCode).toBe(200);
    expect((await carol.post(`/api/workspaces/${openWs}/projects`, { name: "nope" })).statusCode).toBe(403);
    expect((await carol.post("/api/workspaces", { name: "nope" })).statusCode).toBe(403);
    expect((await carol.post("/api/org/invites", { email: "y@acme.com" })).statusCode).toBe(403);
    expect((await carol.get("/api/org/audit")).statusCode).toBe(403);
  });

  it("can't be used by people outside the domain", async () => {
    const outsider = await signUp(t, "out@elsewhere.org");
    expect((await outsider.post("/api/join-requests")).statusCode).toBe(404);
  });
});

describe("private workspaces", () => {
  it("are hidden from org members until they're added", async () => {
    const dev = await inviteAndJoin(t, admin, "dev@acme.com", "member");
    const priv = (await admin.post("/api/workspaces", { name: "Payroll", visibility: "private" })).json().id;
    expect((await dev.get(`/api/workspaces/${priv}`)).statusCode).toBe(404);
    expect((await dev.get("/api/workspaces")).json().map((w: { name: string }) => w.name)).not.toContain("Payroll");

    const devId = (await dev.get("/api/me")).json().user.id;
    expect((await admin.post(`/api/workspaces/${priv}/members`, { userId: devId })).statusCode).toBe(201);
    expect((await dev.get(`/api/workspaces/${priv}`)).statusCode).toBe(200);
  });
});

describe("member management", () => {
  it("de-provisions a removed user immediately", async () => {
    const leaver = await inviteAndJoin(t, admin, "leaver@acme.com", "viewer");
    const id = (await leaver.get("/api/me")).json().user.id;
    expect((await admin.del(`/api/org/members/${id}`)).statusCode).toBe(204);
    // All sessions were revoked.
    expect((await leaver.get("/api/me")).statusCode).toBe(401);
    const log = (await admin.get("/api/org/audit")).json();
    expect(log).toEqual(expect.arrayContaining([expect.objectContaining({ action: "org.member_removed", target: id })]));
  });

  it("never leaves an org without an admin", async () => {
    const id = (await admin.get("/api/me")).json().user.id;
    expect((await admin.patch(`/api/org/members/${id}`, { role: "member" })).statusCode).toBe(400);
  });
});

describe("free plan limits", () => {
  it("caps paid seats at 5 but allows unlimited free Viewers", async () => {
    const tt = await testApp();
    try {
      const owner = await signUp(tt, "owner@small.co");
      await createOrg(owner, "Small Co");
      for (const n of [1, 2, 3, 4]) {
        expect((await owner.post("/api/org/invites", { email: `m${n}@small.co` })).statusCode).toBe(201);
      }
      const sixth = await owner.post("/api/org/invites", { email: "m5@small.co" });
      expect(sixth.statusCode).toBe(402);
      expect(sixth.json().code).toBe("plan_limit");
      expect((await owner.post("/api/org/invites", { email: "m1@small.co" })).statusCode).toBe(201);
      for (const n of [1, 2, 3]) {
        expect((await owner.post("/api/org/invites", { email: `v${n}@small.co`, role: "viewer" })).statusCode).toBe(201);
      }
    } finally {
      await tt.app.close();
    }
  });

  it("caps active projects at 3", async () => {
    for (const n of [1, 2, 3]) {
      expect((await admin.post(`/api/workspaces/${openWs}/projects`, { name: `P${n}` })).statusCode).toBe(201);
    }
    expect((await admin.post(`/api/workspaces/${openWs}/projects`, { name: "P4" })).statusCode).toBe(402);
  });
});

describe("audit log", () => {
  it("records sign-ins and failed sign-ins for the org", async () => {
    await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: { origin: "http://localhost:5173" },
      payload: { email: "ada@acme.com", password: "correct-horse-battery" },
    });
    await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: { origin: "http://localhost:5173" },
      payload: { email: "ada@acme.com", password: "wrong-password-123" },
    });
    const actions = (await admin.get("/api/org/audit")).json().map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["auth.sign_in", "auth.sign_in_failed", "org.created", "org.domain_verified"]));
  });
});

