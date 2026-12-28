/** Pure calculations. No database, no clock: everything they need is passed in. */

export type Metric = {
  id: string; name: string; unit: string; expected: number; dueOn: string;
  badDirection: "below" | "above"; limitPct: number;
};

export type MetricState = "not_verified" | "in_progress" | "on_target" | "deviation" | "overdue";

/** How far the value is on the bad side of the target, as a percentage. Never negative. */
export function adverseDeviationPct(m: Pick<Metric, "expected" | "badDirection">, value: number): number {
  const gap = m.badDirection === "below" ? m.expected - value : value - m.expected;
  return Math.max(0, Math.round((gap / m.expected) * 1e4) / 100);
}

/** Targets are only judged from their due date onwards. `value` must be a verified reading, or null. */
export function assessMetric(m: Metric, value: number | null, today: string): { state: MetricState; deviationPct: number } {
  const due = today >= m.dueOn;
  if (value === null) return { state: due ? "overdue" : "not_verified", deviationPct: 0 };
  const deviationPct = adverseDeviationPct(m, value);
  if (due && deviationPct > m.limitPct) return { state: "deviation", deviationPct };
  const met = m.badDirection === "below" ? value >= m.expected : due && value <= m.expected;
  return { state: due || met ? "on_target" : "in_progress", deviationPct };
}

type Due = { id: string; dueOn: string };
/** The nearest thing still to come on a deal: a target not yet judged, or a milestone not yet reached. */
export function nextUp(
  metrics: (Due & { name: string; expected: number; unit: string; state: MetricState })[], milestones: (Due & { title: string; achieved: boolean })[], today: string, skipId?: string,
): { what: string; amount: { value: number; unit: string } | null; dueOn: string } | null {
  return [
    ...metrics.filter((m) => m.state === "in_progress" || m.state === "not_verified").map((m) => ({ id: m.id, what: m.name, amount: { value: m.expected, unit: m.unit }, dueOn: m.dueOn })),
    ...milestones.filter((m) => !m.achieved && m.dueOn > today).map((m) => ({ id: m.id, what: m.title, amount: null, dueOn: m.dueOn })),
  ].filter((x) => x.id !== skipId).sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0] ?? null;
}

/** By default principal follows what each investor is still owed, and profit follows what each put in. */
export function defaultSplit(principal: number, profit: number, stakes: { deployed: number; outstanding: number }[]) {
  const put = stakes.map((s) => s.deployed), owed = stakes.map((s) => s.outstanding);
  const a = splitByShare(principal, owed.some((n) => n > 0) ? owed : put), b = splitByShare(profit, put);
  return stakes.map((_, i) => ({ principal: a[i]!, profit: b[i]! }));
}

/** Splits kobo in proportion to weights. The parts always add up to the total exactly. */
export function splitByShare(totalKobo: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) throw new Error("Weights must add up to more than zero");
  const parts = weights.map((w) => {
    const product = BigInt(totalKobo) * BigInt(w);
    return { whole: Number(product / BigInt(sum)), rest: product % BigInt(sum) };
  });
  let left = totalKobo - parts.reduce((a, p) => a + p.whole, 0);
  const order = parts.map((_, i) => i).sort((a, b) =>
    parts[a]!.rest === parts[b]!.rest ? a - b : parts[a]!.rest > parts[b]!.rest ? -1 : 1);
  for (const i of order) { if (left <= 0) break; parts[i]!.whole += 1; left -= 1; }
  return parts.map((p) => p.whole);
}

export type Money = { deployed: number; repaid: number; profit: number; outstanding: number };

export function sumMoney(rows: { deployed: number; repaid: number; profit: number }[]): Money {
  const t = rows.reduce((a, r) => ({
    deployed: a.deployed + r.deployed, repaid: a.repaid + r.repaid, profit: a.profit + r.profit,
  }), { deployed: 0, repaid: 0, profit: 0 });
  return { ...t, outstanding: t.deployed - t.repaid };
}

export type Margin = { profitPerUnitKobo: number; marginPct: number };

export function margin(buyKobo: number, sellKobo: number): Margin {
  return { profitPerUnitKobo: sellKobo - buyKobo, marginPct: Math.round(((sellKobo - buyKobo) / sellKobo) * 1000) / 10 };
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function todayInLagos(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(now);
}
