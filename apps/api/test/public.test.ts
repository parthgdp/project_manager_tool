import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csvCell } from "../src/routes/public.js";
import { createOrg, signUp, testApp, type TestApp } from "./helpers.js";

const join = (t: TestApp, payload: object, ip = "203.0.113.7") =>
  t.app.inject({ method: "POST", url: "/api/public/waitlist", payload, remoteAddress: ip });

describe("public waitlist", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp({ PLATFORM_ADMIN_EMAILS: "Owner@Crewline.test" });
  });
  afterAll(() => t.app.close());

  it("accepts a signup without login and doesn't reveal duplicates", async () => {
    const a = await join(t, { email: "Lead@Acme.com", companySize: "10-49", currentTool: "Asana", source: "linkedin" });
    expect(a.statusCode).toBe(201);
    const again = await join(t, { email: "lead@acme.com" });
    expect(again.statusCode).toBe(201);
    expect(again.json()).toEqual(a.json());
  });

  it("validates input", async () => {
    expect((await join(t, { email: "nope" })).statusCode).toBe(400);
    expect((await join(t, { email: "x@y.com", companySize: "huge" })).statusCode).toBe(400);
  });

  it("lets only platform admins export, as CSV, and logs the export", async () => {
    const customer = await signUp(t, "admin@customer.com");
    await createOrg(customer, "Customer Co");
    // An org admin is still not a platform admin.
    expect((await customer.get("/api/platform/waitlist.csv")).statusCode).toBe(403);
    expect((await t.app.inject({ method: "GET", url: "/api/platform/waitlist.csv" })).statusCode).toBe(401);

    const owner = await signUp(t, "owner@crewline.test");
    const res = await owner.get("/api/platform/waitlist.csv");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    const lines = res.body.trim().split("\n");
    expect(lines[0]).toBe("created_at,email,company_size,current_tool,role,source");
    expect(lines.filter((l) => l.includes("lead@acme.com"))).toHaveLength(1);
    expect(lines[1]).toContain('"10-49","Asana","","linkedin"');
  });

  it("is not reachable by customers through the database role either", async () => {
    const { withOrg } = await import("../src/db/tenant.js");
    const { sql } = await import("drizzle-orm");
    await expect(
      withOrg(t.db, { orgId: "x", userId: "y" }, (tx) => tx.execute(sql`select * from waitlist`)),
    ).rejects.toThrow();
  });
});

describe("waitlist abuse protection", () => {
  it("rate-limits one IP to 5 signups a minute", async () => {
    const t = await testApp();
    try {
      const codes = [];
      for (let i = 0; i < 7; i++) codes.push((await join(t, { email: `s${i}@spam.com` }, "198.51.100.9")).statusCode);
      expect(codes.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
      expect(codes[6]).toBe(429);
      // A different IP is unaffected.
      expect((await join(t, { email: "real@person.com" }, "198.51.100.10")).statusCode).toBe(201);
    } finally {
      await t.app.close();
    }
  });

  it("requires a valid bot-check token when Turnstile is configured", async () => {
    const t = await testApp({}, { verifyTurnstile: async (token) => token === "good" });
    try {
      expect((await join(t, { email: "a@b.com" })).statusCode).toBe(400);
      expect((await join(t, { email: "a@b.com", turnstileToken: "bad" })).statusCode).toBe(400);
      expect((await join(t, { email: "a@b.com", turnstileToken: "good" })).statusCode).toBe(201);
    } finally {
      await t.app.close();
    }
  });
});

describe("proxy guard", () => {
  it("rejects requests that don't come through our proxy, except health checks", async () => {
    const secret = "s".repeat(40);
    const t = await testApp({ PROXY_SECRET: secret });
    try {
      expect((await t.app.inject({ method: "GET", url: "/api/health" })).statusCode).toBe(200);
      expect((await join(t, { email: "a@b.com" })).statusCode).toBe(403);
      const ok = await t.app.inject({
        method: "POST", url: "/api/public/waitlist", payload: { email: "a@b.com" },
        headers: { "x-proxy-secret": secret },
      });
      expect(ok.statusCode).toBe(201);
    } finally {
      await t.app.close();
    }
  });
});

describe("csv export safety", () => {
  it("neutralizes spreadsheet formulas and quotes", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe(`"'+1"`);
    expect(csvCell(null)).toBe(`""`);
  });
});
