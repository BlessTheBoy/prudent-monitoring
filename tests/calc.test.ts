import { describe, expect, it } from "vitest";
import { adverseDeviationPct, assessMetric, margin, splitByShare, sumMoney, todayInLagos, type Metric } from "@/domain/calc";

const metric: Metric = { id: "m", name: "Sesame bought", unit: "tonnes", expected: 100, dueOn: "2026-01-30", badDirection: "below", limitPct: 10 };

describe("metric assessment", () => {
  it("flags Alpha's 20% shortfall once the target is due", () => {
    expect(assessMetric(metric, 80, "2026-01-30")).toEqual({ state: "deviation", deviationPct: 20 });
  });
  it("does not judge progress before the due date", () => {
    expect(assessMetric(metric, 40, "2026-01-10").state).toBe("in_progress");
  });
  it("accepts a gap exactly at the limit", () => {
    expect(assessMetric(metric, 90, "2026-02-01").state).toBe("on_target");
  });
  it("reports a missing reading as overdue, not as a shortfall", () => {
    expect(assessMetric(metric, null, "2026-02-01")).toEqual({ state: "overdue", deviationPct: 0 });
    expect(assessMetric(metric, null, "2026-01-01").state).toBe("not_verified");
  });
  it("treats going over as the problem for costs", () => {
    const cost = { ...metric, badDirection: "above" as const };
    expect(assessMetric(cost, 125, "2026-02-01")).toEqual({ state: "deviation", deviationPct: 25 });
    expect(adverseDeviationPct(cost, 80)).toBe(0);
  });
});

describe("money", () => {
  it("splits a pooled repayment by stake", () => {
    expect(splitByShare(70_000_000_00, [150_000_000_00, 200_000_000_00])).toEqual([30_000_000_00, 40_000_000_00]);
  });
  it("never loses a kobo when a split is uneven", () => {
    const parts = splitByShare(100, [1, 1, 1]);
    expect(parts).toEqual([34, 33, 33]);
  });
  it("keeps profit out of outstanding principal", () => {
    expect(sumMoney([{ deployed: 100, repaid: 45, profit: 5 }])).toEqual({ deployed: 100, repaid: 45, profit: 5, outstanding: 55 });
  });
  it("calculates margin on the selling price", () => {
    expect(margin(1_000_000, 1_300_000)).toEqual({ profitPerUnitKobo: 300_000, marginPct: 23.1 });
  });
});

it("uses the Lagos date just after midnight there", () => {
  expect(todayInLagos(new Date("2026-12-26T23:30:00Z"))).toBe("2026-12-27");
});
