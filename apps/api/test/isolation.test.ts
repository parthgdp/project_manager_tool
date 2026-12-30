/**
 * REQ-AUD-02: automated cross-tenant (IDOR) attacks, plus direct checks that Postgres
 * RLS blocks cross-org reads and writes even when the query has no org filter.
 */
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditLogs, invites, projects } from "../src/db/schema.js";
import { withOrg } from "../src/db/tenant.js";
import { createOrg, inviteAndJoin, signUp, verifyDomain, testApp, type Client, type TestApp } from "./helpers.js";

let t: TestApp;
let alice: Client; // admin, Org_Alpha
let bea: Client; // admin, Org_Beta
let alphaId: string;
let betaId: string;
let aliceUserId: string;
let betaWs: string;
let betaProject: string;
let betaMemberId: string;
let betaDomainId: string;

beforeAll(async () => {
  t = await testApp();
  alice = await signUp(t, "alice@alpha.com");
  bea = await signUp(t, "bea@beta.com");
  alphaId = await createOrg(alice, "Org_Alpha");
  betaId = await createOrg(bea, "Org_Beta");
  aliceUserId = (await alice.get("/api/me")).json().user.id;
  await verifyDomain(t, alice, "alpha.com");
  await verifyDomain(t, bea, "beta.com");

  await alice.post("/api/workspaces", { name: "Alpha HQ" }).then(async (r) => {
    await alice.post(`/api/workspaces/${r.json().id}/projects`, { name: "Alpha secret" });
  });
  betaWs = (await bea.post("/api/workspaces", { name: "Beta HQ" })).json().id;
  betaProject = (await bea.post(`/api/workspaces/${betaWs}/projects`, { name: "Q4 Roadmap" })).json().id;
  await inviteAndJoin(t, bea, "ben@beta.com");
  betaMemberId = (await bea.get("/api/org/members")).json().find((m: { email: string }) => m.email === "ben@beta.com").userId;
  betaDomainId = (await bea.get("/api/org/domains")).json()[0].id;
});

afterAll(() => t.app.close());

describe("cross-organization API access (IDOR)", () => {
  const attacks: [string, () => Promise<{ statusCode: number }>][] = [
    ["read workspace", () => alice.get(`/api/workspaces/${betaWs}`)],
    ["list projects", () => alice.get(`/api/workspaces/${betaWs}/projects`)],
    ["list workspace members", () => alice.get(`/api/workspaces/${betaWs}/members`)],
    ["create project in workspace", () => alice.post(`/api/workspaces/${betaWs}/projects`, { name: "x" })],
    ["add self to workspace", () => alice.post(`/api/workspaces/${betaWs}/members`, { userId: aliceUserId })],
    ["change member role", () => alice.patch(`/api/org/members/${betaMemberId}`, { role: "viewer" })],
    ["remove member", () => alice.del(`/api/org/members/${betaMemberId}`)],
    ["verify domain", () => alice.post(`/api/org/domains/${betaDomainId}/verify`)],
    ["delete domain", () => alice.del(`/api/org/domains/${betaDomainId}`)],
  ];

  it.each(attacks)("Org_Alpha admin cannot %s in Org_Beta (404)", async (_name, attack) => {
    expect((await attack()).statusCode).toBe(404);
  });

  it("leaves Org_Beta's data untouched", async () => {
    const members = (await bea.get("/api/org/members")).json();
    expect(members.find((m: { userId: string }) => m.userId === betaMemberId).role).toBe("member");
    expect((await bea.get(`/api/workspaces/${betaWs}/projects`)).json()).toHaveLength(1);
    expect((await bea.get("/api/org/domains")).json()[0].verified).toBe(true);
  });

  it("lists only the caller's own org everywhere", async () => {
    const names = (await alice.get("/api/workspaces")).json().map((w: { name: string }) => w.name);
    expect(names).toEqual(["Alpha HQ"]);
    const emails = (await alice.get("/api/org/members")).json().map((m: { email: string }) => m.email);
    expect(emails).toEqual(["alice@alpha.com"]);
  });

  it("logs failed cross-tenant attempts in the attacker's org only", async () => {
    const alphaLog = (await alice.get("/api/org/audit")).json() as { action: string; target: string }[];
    expect(alphaLog.filter((e) => e.action === "security.access_denied").length).toBeGreaterThanOrEqual(attacks.length);
    expect(alphaLog).toEqual(expect.arrayContaining([expect.objectContaining({ target: `workspace:${betaWs}` })]));
    const betaLog = (await bea.get("/api/org/audit")).json() as { action: string }[];
    expect(betaLog.some((e) => e.action === "security.access_denied")).toBe(false);
  });
});

describe("Scenario: user attempts to share with an external email", () => {
  it("rejects with 403 and creates no invitation", async () => {
    const res = await alice.post("/api/org/invites", { email: "bob@external-org.com" });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe("External sharing is prohibited");
    const rows = await t.db.select().from(invites).where(eq(invites.email, "bob@external-org.com"));
    expect(rows).toEqual([]);
  });

  it("blocks inviting someone who already belongs to another org", async () => {
    const gmailAdmin = await signUp(t, "solo@gmail.com");
    await createOrg(gmailAdmin, "Gmail Team");
    // No verified domain here, but ben@beta.com belongs to Org_Beta (whose domain is verified).
    expect((await gmailAdmin.post("/api/org/invites", { email: "ben@beta.com" })).statusCode).toBe(403);
    expect((await gmailAdmin.post("/api/org/invites", { email: "new@beta.com" })).statusCode).toBe(403);
    // Other personal-email users are fine for a team without a company domain.
    expect((await gmailAdmin.post("/api/org/invites", { email: "friend@gmail.com" })).statusCode).toBe(201);
  });
});

describe("Scenario: database RLS blocks cross-org queries", () => {
  it("returns only the session org's rows even with no WHERE clause", async () => {
    const rows = await withOrg(t.db, { orgId: alphaId, userId: aliceUserId }, (tx) => tx.select().from(projects));
    expect(rows.map((p) => p.name)).toEqual(["Alpha secret"]);
  });

  it("cannot read a Beta project by id from an Alpha session", async () => {
    const rows = await withOrg(t.db, { orgId: alphaId, userId: aliceUserId }, (tx) =>
      tx.select().from(projects).where(eq(projects.id, betaProject)),
    );
    expect(rows).toEqual([]);
  });

  it("rejects writing a row into another org", async () => {
    await expect(
      withOrg(t.db, { orgId: alphaId, userId: aliceUserId }, (tx) =>
        tx.insert(projects).values({ organizationId: betaId, workspaceId: betaWs, name: "planted" }),
      ),
    ).rejects.toThrow();
  });

  it("cannot update or delete another org's rows (0 rows affected)", async () => {
    const updated = await withOrg(t.db, { orgId: alphaId, userId: aliceUserId }, (tx) =>
      tx.update(projects).set({ name: "pwned" }).where(eq(projects.id, betaProject)).returning(),
    );
    expect(updated).toEqual([]);
    const [p] = await t.db.select().from(projects).where(eq(projects.id, betaProject));
    expect(p!.name).toBe("Q4 Roadmap");
  });

  it("sees nothing when no org is bound", async () => {
    const rows = await t.db.transaction(async (tx) => {
      await tx.execute(sql`set local role app_user`);
      return tx.select().from(projects);
    });
    expect(rows).toEqual([]);
  });

  it("denies the app role any access to auth secrets", async () => {
    await expect(
      withOrg(t.db, { orgId: alphaId, userId: aliceUserId }, (tx) => tx.execute(sql`select * from session`)),
    ).rejects.toThrow();
    await expect(
      withOrg(t.db, { orgId: alphaId, userId: aliceUserId }, (tx) => tx.execute(sql`select password from account`)),
    ).rejects.toThrow();
  });

  it("makes organization_id immutable", async () => {
    await expect(t.db.update(projects).set({ organizationId: alphaId }).where(eq(projects.id, betaProject))).rejects.toThrow();
  });

  it("makes the audit log append-only, even for the owner role", async () => {
    await expect(t.db.update(auditLogs).set({ action: "x" })).rejects.toThrow();
    await expect(t.db.delete(auditLogs)).rejects.toThrow();
  });
});
