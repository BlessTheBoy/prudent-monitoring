import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { COMMODITIES, type PriceSource } from "@/domain/catalog";
import { daysBetween } from "@/domain/calc";

/** Latest published value for each metric. Drafts and superseded versions are never read here. */
export async function verifiedReadings(db: DB, dealIds: string[]) {
  const out = new Map<string, { value: number; visitedOn: string; reportId: string }>();
  if (!dealIds.length) return out;
  const rows = await db.select({ metricId: t.readings.metricId, value: t.readings.value, visitedOn: t.reports.visitedOn, reportId: t.reports.id })
    .from(t.readings).innerJoin(t.reports, eq(t.reports.id, t.readings.reportId))
    .where(and(inArray(t.reports.dealId, dealIds), eq(t.reports.status, "published")))
    .orderBy(asc(t.reports.visitedOn), asc(t.reports.publishedAt));
  for (const { metricId, ...r } of rows) out.set(metricId, r);
  return out;
}

export async function verifiedMilestones(db: DB, dealIds: string[]) {
  const out = new Map<string, { achieved: boolean; visitedOn: string }>();
  if (!dealIds.length) return out;
  const rows = await db.select({ milestoneId: t.milestoneChecks.milestoneId, achieved: t.milestoneChecks.achieved, visitedOn: t.reports.visitedOn })
    .from(t.milestoneChecks).innerJoin(t.reports, eq(t.reports.id, t.milestoneChecks.reportId))
    .where(and(inArray(t.reports.dealId, dealIds), eq(t.reports.status, "published")))
    .orderBy(asc(t.reports.visitedOn), asc(t.reports.publishedAt));
  for (const { milestoneId, ...r } of rows) out.set(milestoneId, r);
  return out;
}

/** Each stake with its verified repayments. Pending repayments are not counted. */
export async function stakeMoney(db: DB, dealIds: string[]) {
  if (!dealIds.length) return [];
  const paid = db.select({
    stakeId: t.allocations.stakeId,
    repaid: sql<string>`sum(${t.allocations.principalKobo})`.as("repaid"),
    profit: sql<string>`sum(${t.allocations.profitKobo})`.as("profit"),
  }).from(t.allocations).innerJoin(t.repayments, eq(t.repayments.id, t.allocations.repaymentId))
    .where(eq(t.repayments.status, "verified")).groupBy(t.allocations.stakeId).as("paid");
  const rows = await db.select({
    id: t.stakes.id, dealId: t.stakes.dealId, investorId: t.stakes.investorId, investor: t.organisations.name,
    deployed: t.stakes.amountKobo, agreementRef: t.stakes.agreementRef, accessEndedAt: t.stakes.accessEndedAt,
    repaid: paid.repaid, profit: paid.profit,
  }).from(t.stakes).innerJoin(t.organisations, eq(t.organisations.id, t.stakes.investorId))
    .leftJoin(paid, eq(paid.stakeId, t.stakes.id))
    .where(inArray(t.stakes.dealId, dealIds)).orderBy(asc(t.stakes.createdAt), asc(t.organisations.name));
  return rows.map((r) => ({ ...r, repaid: Number(r.repaid ?? 0), profit: Number(r.profit ?? 0) }));
}

export type MarketPrice = {
  source: PriceSource; perTonne: number; currency: string; priceDate: string; fetchedAt: Date; outdated: boolean;
  nairaPerTonneKobo: number | null; fxRate: number | null; fxDate: string | null;
};
export const FX = "usd_ngn", FX_FRESH_DAYS = 5;

/** Best saved price for a commodity: the first fresh source, otherwise the most recent one marked outdated. */
export async function marketPrice(db: DB, commodity: string | null, today: string): Promise<MarketPrice | null> {
  const sources = commodity ? COMMODITIES[commodity]?.sources : undefined;
  if (!commodity || !sources) return null;
  const latest = (name: string) => db.select().from(t.prices).where(eq(t.prices.commodity, name))
    .orderBy(desc(t.prices.priceDate), desc(t.prices.fetchedAt)).limit(1).then((r) => r[0]);
  const [fx, ...found] = await Promise.all([latest(FX), ...sources.map(async (source) => {
    const [row] = await db.select().from(t.prices).where(and(eq(t.prices.commodity, commodity), eq(t.prices.source, source.id)))
      .orderBy(desc(t.prices.priceDate)).limit(1);
    return row ? { source, row, outdated: daysBetween(row.priceDate, today) > source.freshDays } : null;
  })]);
  const usable = found.filter((x) => x !== null);
  const best = usable.find((x) => !x.outdated) ?? usable.sort((a, b) => b.row.priceDate.localeCompare(a.row.priceDate))[0];
  if (!best) return null;
  const rate = best.row.currency === "NGN" ? 1 : best.row.currency === "USD" ? fx?.perTonne ?? null : null;
  return {
    source: best.source, perTonne: best.row.perTonne, currency: best.row.currency, priceDate: best.row.priceDate,
    fetchedAt: best.row.fetchedAt, outdated: best.outdated,
    nairaPerTonneKobo: rate === null ? null : Math.round(best.row.perTonne * rate * 100),
    fxRate: best.row.currency === "USD" ? rate : null, fxDate: fx?.priceDate ?? null,
  };
}
