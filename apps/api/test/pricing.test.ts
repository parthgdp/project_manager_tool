import { describe, expect, it } from "vitest";
import { asanaSeats, compareCosts, ourPlans, planLimits } from "@crewline/shared";

const cost = (editors: number, viewers: number, vendor: string) =>
  [compareCosts({ editors, viewers }).ours, ...compareCosts({ editors, viewers }).others].find((l) => l.vendor === vendor)!;

describe("cost calculator", () => {
  it("keeps our plan sizes in sync with the enforced plan limits", () => {
    expect(ourPlans.map((p) => p.members)).toEqual([
      planLimits.free.members, planLimits.starter.members, planLimits.team.members, planLimits.business.members,
    ]);
  });

  it("rounds Asana seats to its published increments", () => {
    expect([1, 2, 5, 6, 30, 31, 100, 101, 501].map(asanaSeats)).toEqual([2, 2, 5, 10, 30, 40, 100, 125, 550]);
  });

  it("prices a 40-person team (30 editors, 10 viewers)", () => {
    expect(cost(30, 10, "Crewline")).toMatchObject({ plan: "Team", monthly: 74 });
    expect(cost(30, 10, "Asana").monthly).toBe(439.6); // 40 seats × 10.99
    expect(cost(30, 10, "monday.com").monthly).toBe(270); // viewers free
    expect(cost(30, 10, "ClickUp").monthly).toBe(270);
    expect(cost(30, 10, "Trello").monthly).toBe(200);
    expect(cost(30, 10, "Basecamp")).toMatchObject({ plan: "Pro Unlimited", monthly: 199 });
  });

  it("uses each vendor's minimums and small-team packages", () => {
    expect(cost(1, 0, "monday.com").monthly).toBe(27); // 3-seat minimum
    expect(cost(1, 0, "Asana").monthly).toBe(21.98); // 2 seats
    expect(cost(4, 0, "Basecamp")).toMatchObject({ plan: "Freelancer", monthly: 29 });
    expect(cost(4, 0, "Crewline")).toMatchObject({ plan: "Free", monthly: 0 });
  });

  it("sends very large teams to sales", () => {
    expect(cost(151, 0, "Crewline").monthly).toBeNull();
  });

  it("sanitizes bad input", () => {
    const r = compareCosts({ editors: Number.NaN, viewers: -5 });
    expect(r.ours.plan).toBe("Free");
  });
});
