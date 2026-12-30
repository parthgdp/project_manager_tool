import type { FastifyInstance } from "fastify";
import { waitlistInput } from "@crewline/shared";
import { platformAdmins, type Env } from "../config.js";
import type { Db } from "../db/client.js";
import { addToWaitlist, audit, listWaitlist } from "../db/system.js";
import { clientIp } from "../lib/access.js";
import { HttpError, forbidden, parse } from "../lib/errors.js";

export type TurnstileVerifier = (token: string | undefined, ip: string | null) => Promise<boolean>;

/** Cloudflare Turnstile check. With no secret configured (local dev) it always passes. */
export function turnstileVerifier(secret: string | undefined): TurnstileVerifier {
  if (!secret) return async () => true;
  return async (token, ip) => {
    if (!token) return false;
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set("remoteip", ip);
    try {
      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
      const data = (await res.json()) as { success?: boolean };
      return data.success === true;
    } catch {
      return false;
    }
  };
}

/** No login required. Mounted outside the authenticated scope. */
export async function publicRoutes(app: FastifyInstance, opts: { db: Db; verifyTurnstile: TurnstileVerifier }) {
  const { db, verifyTurnstile } = opts;

  app.post(
    "/api/public/waitlist",
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const input = parse(waitlistInput, req.body);
      if (!(await verifyTurnstile(input.turnstileToken, clientIp(req)))) {
        throw new HttpError(400, "Please complete the bot check and try again", "bot_check_failed");
      }
      await addToWaitlist(db, {
        email: input.email,
        companySize: input.companySize ?? null,
        currentTool: input.currentTool || null,
        role: input.role || null,
        source: input.source || null,
        ipAddress: clientIp(req),
      });
      // Same answer whether or not the email was already on the list, so the form
      // can't be used to check who has signed up.
      reply.code(201);
      return { ok: true };
    },
  );
}

/** Platform-owner tools. Mounted inside the authenticated scope (req.user is set). */
export async function platformRoutes(app: FastifyInstance, opts: { db: Db; env: Env }) {
  const { db, env } = opts;
  const admins = platformAdmins(env);

  app.get("/api/platform/waitlist.csv", async (req, reply) => {
    if (!admins.has(req.user.email.toLowerCase())) throw forbidden("Platform admins only");
    const rows = await listWaitlist(db);
    await audit(db, {
      orgId: null, actorUserId: req.user.id, action: "platform.waitlist_exported",
      ipAddress: clientIp(req), metadata: { rows: rows.length },
    });
    const header = ["created_at", "email", "company_size", "current_tool", "role", "source"];
    const lines = rows.map((r) =>
      [r.createdAt.toISOString(), r.email, r.companySize, r.currentTool, r.role, r.source].map(csvCell).join(","),
    );
    reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="waitlist-${new Date().toISOString().slice(0, 10)}.csv"`);
    return [header.join(","), ...lines].join("\n") + "\n";
  });
}

/** Quotes a CSV cell and neutralizes spreadsheet formulas (CSV injection). */
export function csvCell(v: string | null | undefined): string {
  let s = v ?? "";
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}
