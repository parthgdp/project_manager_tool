import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, signUp, testApp } from "./helpers.js";

let app: FastifyInstance;
let alice: ReturnType<typeof as>;
let bob: ReturnType<typeof as>;
let aliceWs: string;

beforeAll(async () => {
  ({ app } = await testApp());
  alice = as(app, (await signUp(app, "alice@example.com")).cookie);
  bob = as(app, (await signUp(app, "bob@example.com")).cookie);
  const res = await alice.post("/api/workspaces", { name: "Alice Agency" });
  expect(res.statusCode).toBe(201);
  aliceWs = res.json().id;
});

afterAll(() => app.close());

describe("auth", () => {
  it("rejects unauthenticated requests", async () => {
    const res = await app.inject({ method: "GET", url: "/api/me" });
    expect(res.statusCode).toBe(401);
  });

  it("returns the signed-in user's workspaces with their role", async () => {
    const res = await alice.get("/api/me");
    expect(res.statusCode).toBe(200);
    expect(res.json().workspaces).toMatchObject([{ id: aliceWs, name: "Alice Agency", role: "owner", plan: "free" }]);
  });
});

describe("tenancy isolation", () => {
  it("hides another workspace's members and projects (404, not 403)", async () => {
    expect((await bob.get(`/api/workspaces/${aliceWs}/members`)).statusCode).toBe(404);
    expect((await bob.get(`/api/workspaces/${aliceWs}/projects`)).statusCode).toBe(404);
    expect((await bob.post(`/api/workspaces/${aliceWs}/projects`, { name: "sneaky" })).statusCode).toBe(404);
    expect((await bob.post(`/api/workspaces/${aliceWs}/invites`, { email: "x@example.com" })).statusCode).toBe(404);
  });

  it("does not list other workspaces in /api/me", async () => {
    expect((await bob.get("/api/me")).json().workspaces).toEqual([]);
  });
});

describe("invites", () => {
  it("lets an invited user join with the invited role", async () => {
    const inv = await alice.post(`/api/workspaces/${aliceWs}/invites`, { email: "Bob@Example.com", role: "guest" });
    expect(inv.statusCode).toBe(201);
    const accept = await bob.post(`/api/invites/${inv.json().token}/accept`);
    expect(accept.statusCode).toBe(200);

    const members = (await alice.get(`/api/workspaces/${aliceWs}/members`)).json();
    expect(members).toEqual(
      expect.arrayContaining([expect.objectContaining({ email: "bob@example.com", role: "guest" })]),
    );
    // Guests can read but not create projects.
    expect((await bob.get(`/api/workspaces/${aliceWs}/projects`)).statusCode).toBe(200);
    expect((await bob.post(`/api/workspaces/${aliceWs}/projects`, { name: "nope" })).statusCode).toBe(403);
    // ...and can't invite.
    expect((await bob.post(`/api/workspaces/${aliceWs}/invites`, { email: "c@example.com" })).statusCode).toBe(403);
  });

  it("refuses an invite accepted by the wrong account", async () => {
    const inv = await alice.post(`/api/workspaces/${aliceWs}/invites`, { email: "carol@example.com" });
    const res = await bob.post(`/api/invites/${inv.json().token}/accept`);
    expect(res.statusCode).toBe(403);
  });

  it("validates input", async () => {
    const res = await alice.post(`/api/workspaces/${aliceWs}/invites`, { email: "not-an-email" });
    expect(res.statusCode).toBe(400);
  });
});

describe("free plan limits", () => {
  it("caps billable members at 5 but always allows free guests", async () => {
    const { app: a } = await testApp();
    try {
      const owner = as(a, (await signUp(a, "owner@example.com")).cookie);
      const ws = (await owner.post("/api/workspaces", { name: "Small Co" })).json().id;
      // Owner is seat 1; 4 pending member invites fill seats 2–5.
      for (const n of [1, 2, 3, 4]) {
        expect((await owner.post(`/api/workspaces/${ws}/invites`, { email: `m${n}@example.com` })).statusCode).toBe(201);
      }
      const sixth = await owner.post(`/api/workspaces/${ws}/invites`, { email: "m5@example.com" });
      expect(sixth.statusCode).toBe(402);
      expect(sixth.json().code).toBe("plan_limit");
      // Re-sending an existing invite doesn't count twice.
      expect((await owner.post(`/api/workspaces/${ws}/invites`, { email: "m1@example.com" })).statusCode).toBe(201);
      // Guests are unlimited.
      for (const n of [1, 2, 3]) {
        expect(
          (await owner.post(`/api/workspaces/${ws}/invites`, { email: `g${n}@example.com`, role: "guest" })).statusCode,
        ).toBe(201);
      }
    } finally {
      await a.close();
    }
  });

  it("caps active projects at 3", async () => {
    for (const n of [1, 2, 3]) {
      expect((await alice.post(`/api/workspaces/${aliceWs}/projects`, { name: `P${n}` })).statusCode).toBe(201);
    }
    expect((await alice.post(`/api/workspaces/${aliceWs}/projects`, { name: "P4" })).statusCode).toBe(402);
  });
});
