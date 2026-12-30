/*
 * Cost comparison for the landing-page calculator.
 *
 * Competitor prices were read from each vendor's own pricing page on PRICES_CHECKED_ON.
 * Re-check them before every public release (WEEKLY_PLAN W15-B2). Only numbers the pages
 * actually stated are used; where a vendor's rules weren't confirmed (e.g. monday.com's
 * seat bundles) we use the cheaper assumption, so we never overstate a competitor's price.
 *
 * Everything here is "billed annually", the only basis every vendor published.
 */

import { PRODUCT_NAME } from "./brand.js";

export const PRICES_CHECKED_ON = "2026-12-30";

export type TeamInput = {
  /** People who create and edit work (need a full seat almost everywhere). */
  editors: number;
  /** Coworkers who only need to view (internal, same company). */
  viewers: number;
};

export type CostLine = {
  vendor: string;
  plan: string;
  /** Monthly cost, billed annually. null = not available for this team size (contact sales). */
  monthly: number | null;
  /** How the number was worked out, shown under the result. */
  basis: string;
  source: string;
  isUs?: boolean;
};

// ---- Our plans (must match planLimits in index.ts) -----------------------

export const ourPlans = [
  { plan: "Free", members: 5, annualMonthly: 0, monthly: 0 },
  { plan: "Starter", members: 15, annualMonthly: 32, monthly: 39 },
  { plan: "Team", members: 50, annualMonthly: 74, monthly: 89 },
  { plan: "Business", members: 150, annualMonthly: 157, monthly: 189 },
] as const;

function ours({ editors }: TeamInput): CostLine {
  const p = ourPlans.find((x) => editors <= x.members);
  return {
    vendor: PRODUCT_NAME,
    plan: p ? p.plan : "Enterprise",
    monthly: p ? p.annualMonthly : null,
    basis: p
      ? `Flat price for up to ${p.members} editors. Viewers are always free.`
      : "Over 150 editors: contact us.",
    source: "",
    isUs: true,
  };
}

// ---- Asana ---------------------------------------------------------------
// Starter $10.99/user/mo billed annually. Seats are sold in increments:
// 2–5 users by 1, up to 30 by 5, up to 100 by 10, up to 500 by 25, then by 50.
// Asana's free guests are people *outside* your company, so internal viewers need seats.

export function asanaSeats(users: number): number {
  const n = Math.max(2, users);
  const step = n <= 5 ? 1 : n <= 30 ? 5 : n <= 100 ? 10 : n <= 500 ? 25 : 50;
  return Math.ceil(n / step) * step;
}

function asana({ editors, viewers }: TeamInput): CostLine {
  const seats = asanaSeats(editors + viewers);
  return {
    vendor: "Asana",
    plan: "Starter",
    monthly: round2(seats * 10.99),
    basis: `${seats} seats × $10.99 (seats are sold in increments; internal viewers need a seat).`,
    source: "https://asana.com/pricing",
  };
}

// ---- monday.com (work management) ----------------------------------------
// Basic $9/seat/mo billed annually, unlimited free viewers, plans start at 3 seats.
// Seat bundles above 3 weren't confirmed, so we assume exact seat counts (cheapest case).

function monday({ editors }: TeamInput): CostLine {
  const seats = Math.max(3, editors);
  return {
    vendor: "monday.com",
    plan: "Basic",
    monthly: round2(seats * 9),
    basis: `${seats} seats × $9 (3-seat minimum; viewers free). Seats may be sold in larger bundles, so the real bill can be higher.`,
    source: "https://monday.com/pricing",
  };
}

// ---- ClickUp -------------------------------------------------------------
// Core $9/user/mo billed yearly. Paid plans include unlimited read-only guests.

function clickup({ editors }: TeamInput): CostLine {
  const seats = Math.max(1, editors);
  return {
    vendor: "ClickUp",
    plan: "Core",
    monthly: round2(seats * 9),
    basis: `${seats} users × $9 (view-only people can be free read-only guests).`,
    source: "https://clickup.com/pricing",
  };
}

// ---- Trello --------------------------------------------------------------
// Standard $5/user/mo billed annually. Everyone in the workspace is a paid member.

function trello({ editors, viewers }: TeamInput): CostLine {
  const seats = Math.max(1, editors + viewers);
  return {
    vendor: "Trello",
    plan: "Standard",
    monthly: round2(seats * 5),
    basis: `${seats} members × $5 (no timeline/Gantt on this plan).`,
    source: "https://trello.com/pricing",
  };
}

// ---- Basecamp ------------------------------------------------------------
// Flat packages; every person (incl. guests) counts toward the user cap:
// Freelancer $29 (5 users), Pro $79 (10), Pro Plus $99 (15), Pro Unlimited $199 billed annually.

const basecampPackages = [
  { plan: "Freelancer", users: 5, price: 29 },
  { plan: "Pro", users: 10, price: 79 },
  { plan: "Pro Plus", users: 15, price: 99 },
  { plan: "Pro Unlimited", users: Infinity, price: 199 },
] as const;

function basecamp({ editors, viewers }: TeamInput): CostLine {
  const total = editors + viewers;
  const p = basecampPackages.find((x) => total <= x.users)!;
  return {
    vendor: "Basecamp",
    plan: p.plan,
    monthly: p.price,
    basis:
      p.users === Infinity
        ? "Flat price, unlimited users (no Gantt charts or automations)."
        : `Flat price for up to ${p.users} users; project limits apply.`,
    source: "https://basecamp.com/pricing",
  };
}

// ---- Public API ----------------------------------------------------------

export function compareCosts(input: TeamInput): { ours: CostLine; others: CostLine[] } {
  const clean: TeamInput = {
    editors: clampInt(input.editors, 1, 10_000),
    viewers: clampInt(input.viewers, 0, 10_000),
  };
  return {
    ours: ours(clean),
    others: [asana(clean), monday(clean), clickup(clean), trello(clean), basecamp(clean)],
  };
}

function clampInt(n: number, min: number, max: number) {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
