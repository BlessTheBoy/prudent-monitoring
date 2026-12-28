import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { alertInput, reasons, recommendationInput } from "@/domain/schemas";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { assessMetric, daysBetween, todayInLagos } from "@/domain/calc";
import { clip, day, naira, quantity } from "@/domain/format";
import { AppError, audit, lockDeal, notify, requireDeal, requireManager, requireStaff, type Actor } from "./core";
import { FX_FRESH_DAYS, marketPrice, verifiedMilestones, verifiedReadings } from "./facts";

type Condition = { key: string; kind: "metric" | "milestone" | "price" | "overdue"; audience: "everyone" | "prudent"; title: string; detail: string; offBy?: number };

/** Everything currently wrong with a deal, judged from verified information only. */
async function findConditions(tx: DB, deal: typeof t.deals.$inferSelect, today: string): Promise<{ found: Condition[]; priceKnown: boolean }> {
  const found: Condition[] = [];
  const [metrics, milestones, readings, checks] = [
    await tx.select().from(t.metrics).where(eq(t.metrics.dealId, deal.id)),
    await tx.select().from(t.milestones).where(eq(t.milestones.dealId, deal.id)),
    await verifiedReadings(tx, [deal.id]), await verifiedMilestones(tx, [deal.id])];

  for (const m of metrics) {
    const value = readings.get(m.id)?.value ?? null;
    const { state, deviationPct } = assessMetric(m, value, today);
    if (state === "deviation" && value !== null) found.push({
      key: `metric:${m.id}`, kind: "metric", audience: "everyone", offBy: deviationPct,
      title: `${m.name} is ${deviationPct}% ${m.badDirection} target`,
      detail: `Prudent verified ${quantity(value, m.unit)} against a target of ${quantity(m.expected, m.unit)} due ${day(m.dueOn)}. The agreed limit is ${m.limitPct}%.`,
    });
    if (state === "overdue") found.push({
      key: `overdue:${m.id}`, kind: "overdue", audience: "prudent", title: `Verification overdue: ${m.name}`,
      detail: `The target was due ${day(m.dueOn)} and has no verified reading yet.`,
    });
  }
  for (const m of milestones) {
    if (today < m.dueOn) continue;
    const check = checks.get(m.id);
    if (check?.achieved) continue;
    found.push(check
      ? { key: `milestone:${m.id}`, kind: "milestone", audience: "everyone", title: `Milestone missed: ${m.title}`, detail: `It was due ${day(m.dueOn)}. Prudent's visit on ${day(check.visitedOn)} confirmed it had not been reached.` }
      : { key: `overdue:${m.id}`, kind: "overdue", audience: "prudent", title: `Verification overdue: ${m.title}`, detail: `The milestone was due ${day(m.dueOn)} and has not been checked yet.` });
  }
  const price = deal.sellPriceKobo ? await marketPrice(tx, deal.commodity, today) : null;
  const usable = !!price?.source.canAlert && !price.outdated && price.nairaPerTonneKobo !== null && !!price.fxDate && daysBetween(price.fxDate, today) <= FX_FRESH_DAYS;
  if (usable && price?.nairaPerTonneKobo) {
    const drop = Math.round((1 - price.nairaPerTonneKobo / deal.sellPriceKobo!) * 1000) / 10;
    if (drop > deal.priceAlertPct) found.push({
      key: "price", kind: "price", audience: "everyone", title: `Market price is ${drop}% below the planned selling price`,
      detail: `The market price is about ${naira(Math.round(price.nairaPerTonneKobo / 1e5) * 1e5)} a tonne. This deal planned to sell at ${naira(deal.sellPriceKobo!)}. Source: ${price.source.name}, ${day(price.priceDate)}.`,
    });
  }
  return { found, priceKnown: usable || !deal.sellPriceKobo };
}

/** Opens, updates and closes alerts so they match the verified facts. Safe to run any number of times. */
export async function runChecks(tx: DB, dealId: string, today = todayInLagos()) {
  const deal = await lockDeal(tx, dealId);
  if (deal.status !== "live") return;
  const { found, priceKnown } = await findConditions(tx, deal, today), conditions = new Map(found.map((c) => [c.key, c]));
  const existing = (await tx.select().from(t.alerts).where(eq(t.alerts.dealId, dealId))).filter((a) => a.kind !== "manual");

  for (const a of existing) {
    const c = conditions.get(a.conditionKey);
    conditions.delete(a.conditionKey);
    if (!c) {
      if (!a.conditionActive) continue;
      if (a.kind === "price" && !priceKnown) continue; // no fresh price is not good news: leave the alert as it is
      const close = a.status === "open";
      await tx.update(t.alerts).set({ conditionActive: false, ...(close ? { status: "resolved" as const, resolvedAt: new Date(), resolutionNote: a.kind === "price" ? "The market price is back within the agreed limit." : "Cleared by newer verified information." } : {}) }).where(eq(t.alerts.id, a.id));
      if (close) await audit(tx, null, { action: "alert.cleared", summary: `Alert cleared: ${a.title}`, dealId, entityId: a.id, audience: a.audience });
      continue;
    }
    // A manager's decision to close an alert stands until the condition returns or the verified facts change.
    const reopen = a.status === "resolved" && (!a.conditionActive || (a.kind !== "price" && a.detail !== c.detail));
    if (a.status === "resolved" && !reopen) continue;
    await tx.update(t.alerts).set({ title: c.title, detail: c.detail, conditionActive: true, ...(reopen ? { status: "open" as const, createdAt: new Date(), resolvedAt: null, resolvedBy: null, resolutionNote: null } : {}) }).where(eq(t.alerts.id, a.id));
    if (reopen) await announce(tx, dealId, a.id, c);
    // Small movements stay quiet; a clearly bigger shortfall is news.
    else if (c.offBy && c.offBy - parseFloat(/([\d.]+)%/.exec(a.title)?.[1] ?? "0") >= 5) await notify(tx, null, dealId, `Risk alert got worse: ${c.title}`, c.audience);
  }
  for (const c of conditions.values()) {
    const [row] = await tx.insert(t.alerts).values({ dealId, kind: c.kind, conditionKey: c.key, audience: c.audience, title: c.title, detail: c.detail }).returning();
    await announce(tx, dealId, row!.id, c);
  }
}
async function announce(tx: DB, dealId: string, alertId: string, c: Pick<Condition, "audience" | "title" | "kind">) {
  await audit(tx, null, { action: "alert.opened", summary: `Alert raised: ${c.title}`, dealId, entityId: alertId, audience: c.audience });
  await notify(tx, null, dealId, c.kind === "overdue" ? c.title : `New risk alert: ${c.title}`, c.audience);
}

export async function runAllChecks(db: DB, today = todayInLagos()) {
  const live = await db.select({ id: t.deals.id }).from(t.deals).where(eq(t.deals.status, "live"));
  for (const d of live) await db.transaction((tx) => runChecks(tx as unknown as DB, d.id, today));
}

const requireLive = (deal: { status: string }) => { if (deal.status !== "live") throw new AppError("This can only be added to a live deal.", "conflict"); };
export async function raiseAlert(db: DB, a: Actor, input: unknown) {
  requireManager(a);
  const v = alertInput.parse(input);
  requireLive(await requireDeal(db, a, v.dealId));
  return db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const id = crypto.randomUUID();
    await tx.insert(t.alerts).values({ id, dealId: v.dealId, kind: "manual", conditionKey: `manual:${id}`, audience: "everyone", title: v.title, detail: v.detail });
    await audit(tx, a, { action: "alert.opened", summary: `Alert raised: ${v.title}`, dealId: v.dealId, entityId: id, audience: "everyone" });
    await notify(tx, a, v.dealId, `New risk alert: ${v.title}`, "everyone");
    return id;
  });
}

export async function resolveAlert(db: DB, a: Actor, input: unknown) {
  requireManager(a);
  const v = z.object({ alertId: z.uuid(), note: reasons.closeAlert }).parse(input);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const [row] = await tx.update(t.alerts).set({ status: "resolved", resolvedAt: new Date(), resolvedBy: a.id, resolutionNote: v.note })
      .where(and(eq(t.alerts.id, v.alertId), eq(t.alerts.status, "open"))).returning();
    if (!row) throw new AppError("This alert is already closed.", "conflict");
    await audit(tx, a, { action: "alert.resolved", summary: `Alert closed: ${row.title}. ${v.note}`, dealId: row.dealId, entityId: row.id, audience: row.audience });
    if (row.audience === "everyone") await notify(tx, a, row.dealId, `Alert closed: ${row.title}`, "everyone");
  });
}

export async function draftRecommendation(db: DB, a: Actor, input: unknown) {
  requireStaff(a);
  const v = recommendationInput.parse(input);
  requireLive(await requireDeal(db, a, v.dealId));
  if (v.alertId) {
    const [alert] = await db.select().from(t.alerts).where(and(eq(t.alerts.id, v.alertId), eq(t.alerts.dealId, v.dealId)));
    if (!alert) throw new AppError("That alert belongs to a different deal.");
    if (alert.audience === "prudent") throw new AppError("That alert is an internal task, so it can't be shared with a recommendation.");
  }
  return db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const [row] = await tx.insert(t.recommendations).values({ ...v, createdBy: a.id }).returning();
    await audit(tx, a, { action: "recommendation.drafted", summary: "Recommendation drafted", dealId: v.dealId, entityId: row!.id });
    return row!.id;
  });
}

export async function publishRecommendation(db: DB, a: Actor, recommendationId: string) {
  requireManager(a);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const [row] = await tx.update(t.recommendations).set({ status: "published", verifiedBy: a.id, publishedAt: new Date() })
      .where(and(eq(t.recommendations.id, recommendationId), eq(t.recommendations.status, "draft"))).returning();
    if (!row) throw new AppError("This recommendation has already been published.", "conflict");
    await audit(tx, a, { action: "recommendation.published", summary: `Recommendation published: ${row.action}`, dealId: row.dealId, entityId: row.id, audience: "everyone" });
    await notify(tx, a, row.dealId, `Prudent recommends: ${clip(row.action)}`, "everyone");
  });
}

export async function completeRecommendation(db: DB, a: Actor, recommendationId: string) {
  requireManager(a);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const [row] = await tx.update(t.recommendations).set({ status: "done" })
      .where(and(eq(t.recommendations.id, recommendationId), eq(t.recommendations.status, "published"))).returning();
    if (!row) throw new AppError("Only a published recommendation can be marked as done.", "conflict");
    await audit(tx, a, { action: "recommendation.done", summary: `Recommendation completed: ${row.action}`, dealId: row.dealId, entityId: row.id, audience: "everyone" });
  });
}
