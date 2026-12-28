import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { assessMetric, margin, nextUp, sumMoney, todayInLagos } from "@/domain/calc";
import { day, naira, quantity } from "@/domain/format";
import { AppError, isStaff, requireDeal, requireStaff, visibleDeals, type Actor } from "./core";
import { marketPrice, stakeMoney, verifiedMilestones, verifiedReadings } from "./facts";

const names = async (db: DB) => new Map((await db.select({ id: t.users.id, name: t.users.name }).from(t.users)).map((u) => [u.id, u.name]));
const evidenceFields = { id: t.evidence.id, reportId: t.evidence.reportId, repaymentId: t.evidence.repaymentId, filename: t.evidence.filename, mime: t.evidence.mime, size: t.evidence.size };

/** The home page for every role: only the person's own deals, with money that is theirs to see. */
export async function portfolio(db: DB, a: Actor, today = todayInLagos()) {
  const deals = await db.select({ deal: t.deals, investee: t.organisations.name }).from(t.deals)
    .innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId)).where(visibleDeals(db, a)).orderBy(asc(t.deals.reference));
  const ids = deals.map((d) => d.deal.id);
  const stakes = await stakeMoney(db, ids);
  const own = a.role === "investor" ? stakes.filter((s) => s.investorId === a.organisationId) : stakes;
  const live = deals.filter((d) => d.deal.status === "live").map((d) => d.deal.id);
  const alerts = !live.length ? [] : await db.select().from(t.alerts).where(and(inArray(t.alerts.dealId, live), eq(t.alerts.status, "open"), eq(t.alerts.audience, "everyone"))).orderBy(desc(t.alerts.createdAt));
  const advice = !alerts.length ? [] : await db.select().from(t.recommendations).where(and(inArray(t.recommendations.alertId, alerts.map((x) => x.id)), ne(t.recommendations.status, "draft"))).orderBy(desc(t.recommendations.status), desc(t.recommendations.publishedAt));
  const readings = await verifiedReadings(db, ids);
  const metrics = ids.length ? await db.select().from(t.metrics).where(inArray(t.metrics.dealId, ids)).orderBy(asc(t.metrics.dueOn), asc(t.metrics.name)) : [];
  const steps = ids.length ? await db.select().from(t.milestones).where(inArray(t.milestones.dealId, ids)) : [], checks = await verifiedMilestones(db, ids);
  const visits = ids.length ? await db.select({ dealId: t.reports.dealId, on: sql<string>`max(${t.reports.visitedOn})::text` }).from(t.reports).where(and(inArray(t.reports.dealId, ids), eq(t.reports.status, "published"))).groupBy(t.reports.dealId) : [];
  const rows = deals.map(({ deal, investee }) => {
    const targets = metrics.filter((m) => m.dealId === deal.id).map((m) => { const value = readings.get(m.id)?.value ?? null; return { ...m, value, ...assessMetric(m, value, today) }; });
    // A missed target comes first, then the earliest one still open, then the last one met.
    const shown = targets.find((m) => m.state === "deviation") ?? targets.find((m) => m.state !== "on_target") ?? targets.at(-1) ?? null;
    return {
    id: deal.id, reference: deal.reference, investee, commodity: deal.commodity, sector: deal.sector, status: deal.status,
    lastVisitOn: visits.find((x) => x.dealId === deal.id)?.on ?? null,
    money: sumMoney(own.filter((s) => s.dealId === deal.id)),
    openAlerts: alerts.filter((x) => x.dealId === deal.id).length,
    progress: shown && { name: shown.name, unit: shown.unit, expected: shown.expected, dueOn: shown.dueOn, badDirection: shown.badDirection, value: shown.value, state: shown.state, deviationPct: shown.deviationPct },
    next: deal.status === "closed" ? null : nextUp(targets, steps.filter((m) => m.dealId === deal.id).map((m) => ({ ...m, achieved: !!checks.get(m.id)?.achieved })), today, shown?.id),
  }; });
  return {
    totals: sumMoney(rows.filter((r) => r.status !== "draft").map((r) => r.money)), deals: rows,
    alerts: alerts.map((x) => ({
      id: x.id, dealId: x.dealId, title: x.title, detail: x.detail, createdAt: x.createdAt,
      investee: rows.find((r) => r.id === x.dealId)!.investee, outstanding: rows.find((r) => r.id === x.dealId)!.money.outstanding,
      recommendation: advice.filter((r) => r.alertId === x.id).map((r) => ({ action: r.action, owner: r.owner, dueOn: r.dueOn, status: r.status }))[0] ?? null,
    })),
  };
}
export type Portfolio = Awaited<ReturnType<typeof portfolio>>;

/** One deal, assembled for this person. Anything they may not see is left out here, not hidden in the page. */
export async function dealView(db: DB, a: Actor, dealId: string, today = todayInLagos()) {
  const deal = await requireDeal(db, a, dealId);
  const staff = isStaff(a), who = await names(db);
  const [investee] = await db.select().from(t.organisations).where(eq(t.organisations.id, deal.investeeId));
  const stakes = await stakeMoney(db, [dealId]);
  const mine = a.role === "investor" ? stakes.filter((s) => s.investorId === a.organisationId) : stakes;
  const total = sumMoney(stakes), money = sumMoney(mine);

  const readings = await verifiedReadings(db, [dealId]), checks = await verifiedMilestones(db, [dealId]);
  const metrics = (await db.select().from(t.metrics).where(eq(t.metrics.dealId, dealId)).orderBy(asc(t.metrics.dueOn), asc(t.metrics.name))).map((m) => {
    const r = readings.get(m.id);
    return { ...m, value: r?.value ?? null, verifiedOn: r?.visitedOn ?? null, ...assessMetric(m, r?.value ?? null, today) };
  });
  const milestones = (await db.select().from(t.milestones).where(eq(t.milestones.dealId, dealId)).orderBy(asc(t.milestones.dueOn))).map((m) => {
    const c = checks.get(m.id);
    return { ...m, state: c?.achieved ? "achieved" as const : today < m.dueOn ? "upcoming" as const : c ? "missed" as const : "unchecked" as const };
  });

  const reportRows = (await db.select().from(t.reports).where(eq(t.reports.dealId, dealId)).orderBy(desc(t.reports.visitedOn), desc(t.reports.version)))
    .filter((r) => staff || r.status === "published" || r.status === "superseded");
  const rids = reportRows.map((r) => r.id);
  const files = await db.select(evidenceFields).from(t.evidence).where(eq(t.evidence.dealId, dealId)).orderBy(asc(t.evidence.createdAt));
  const reportReadings = rids.length ? await db.select().from(t.readings).where(inArray(t.readings.reportId, rids)) : [];
  const reportChecks = rids.length ? await db.select().from(t.milestoneChecks).where(inArray(t.milestoneChecks.reportId, rids)) : [];
  const reportNotes = rids.length ? await db.select().from(t.observations).where(inArray(t.observations.reportId, rids)) : [];
  const reports = reportRows.map((r) => ({
    id: r.id, seriesId: r.seriesId, version: r.version, status: r.status, title: r.title, visitedOn: r.visitedOn, summary: r.summary,
    amendmentReason: r.amendmentReason, returnNote: staff ? r.returnNote : null, publishedAt: r.publishedAt,
    preparedBy: who.get(r.preparedBy)!, verifiedBy: r.verifiedBy ? who.get(r.verifiedBy)! : null, selfVerified: r.verifiedBy === r.preparedBy,
    readings: reportReadings.filter((x) => x.reportId === r.id).map((x) => ({ metricId: x.metricId, value: x.value })),
    milestones: reportChecks.filter((x) => x.reportId === r.id).map((x) => ({ milestoneId: x.milestoneId, achieved: x.achieved })),
    observations: reportNotes.filter((x) => x.reportId === r.id).map((x) => ({ level: x.level, text: x.text })),
    evidence: files.filter((f) => f.reportId === r.id),
  }));

  const repaymentRows = (await db.select().from(t.repayments).where(eq(t.repayments.dealId, dealId)).orderBy(desc(t.repayments.paidOn), desc(t.repayments.createdAt)))
    .filter((r) => staff || r.status === "verified");
  const lines = repaymentRows.length ? await db.select().from(t.allocations).where(inArray(t.allocations.repaymentId, repaymentRows.map((r) => r.id))) : [];
  const repayments = repaymentRows.map((r) => {
    const all = lines.filter((l) => l.repaymentId === r.id), visible = all.filter((l) => mine.some((s) => s.id === l.stakeId));
    const add = (ls: typeof lines) => ({ principal: ls.reduce((n, l) => n + l.principalKobo, 0), profit: ls.reduce((n, l) => n + l.profitKobo, 0) });
    return {
      id: r.id, status: r.status, paidOn: r.paidOn, reference: a.role === "investor" && stakes.length > 1 ? null : r.reference,
      returnNote: staff ? r.returnNote : null, recordedBy: who.get(r.recordedBy)!, verifiedBy: r.verifiedBy ? who.get(r.verifiedBy)! : null, selfVerified: r.verifiedBy === r.recordedBy,
      ...add(visible), total: add(all),
      split: a.role === "investor" ? [] : visible.map((l) => ({ investor: mine.find((s) => s.id === l.stakeId)!.investor, principal: l.principalKobo, profit: l.profitKobo })),
      evidence: a.role === "investor" && stakes.length > 1 ? [] : files.filter((f) => f.repaymentId === r.id),
    };
  });

  const market = await marketPrice(db, deal.commodity, today);
  /** The figures behind an alert, so the page can show numbers in place of a sentence. */
  const alertFacts = (key: string): [string, string][] | null => {
    const id = key.split(":")[1], m = metrics.find((x) => x.id === id), step = milestones.find((x) => x.id === id), check = checks.get(id ?? "");
    if (m && m.value !== null) return [["Verified", quantity(m.value, m.unit)], ["Target", quantity(m.expected, m.unit)], ["Was due", day(m.dueOn)], ["Agreed limit", `${m.limitPct}%`]];
    if (step && check) return [["Was due", day(step.dueOn)], ["Checked on site", day(check.visitedOn)]];
    if (key === "price" && market?.nairaPerTonneKobo && !market.outdated && deal.sellPriceKobo) return [["Market price", naira(Math.round(market.nairaPerTonneKobo / 1e5) * 1e5)], ["Planned sell", naira(deal.sellPriceKobo)], ["Agreed limit", `${deal.priceAlertPct}%`]];
    return null;
  };
  const alerts = (await db.select().from(t.alerts).where(eq(t.alerts.dealId, dealId)).orderBy(asc(t.alerts.status), desc(t.alerts.createdAt)))
    .filter((x) => staff || x.audience === "everyone")
    .map(({ conditionKey, conditionActive: _c, resolvedBy, ...x }) => ({ ...x, facts: x.status === "open" ? alertFacts(conditionKey) : null, closedBy: resolvedBy ? who.get(resolvedBy)! : null }));
  const recommendations = (await db.select().from(t.recommendations).where(eq(t.recommendations.dealId, dealId)).orderBy(desc(t.recommendations.createdAt)))
    .filter((r) => staff || r.status !== "draft")
    .map((r) => ({ id: r.id, alertId: r.alertId, action: r.action, owner: r.owner, dueOn: r.dueOn, status: r.status, createdBy: who.get(r.createdBy)!, publishedAt: r.publishedAt }));
  const history = (await db.select().from(t.auditLog).where(eq(t.auditLog.dealId, dealId)).orderBy(desc(t.auditLog.at)))
    .filter((h) => staff || h.audience === "everyone")
    .map((h) => ({ id: h.id, at: h.at, actor: h.actorName, summary: h.summary, internal: h.audience === "prudent" }));

  const priceHistory = market && deal.commodity ? (await db.select({ date: t.prices.priceDate, perTonne: t.prices.perTonne }).from(t.prices)
    .where(and(eq(t.prices.commodity, deal.commodity), eq(t.prices.source, market.source.id))).orderBy(asc(t.prices.priceDate))) : [];
  const { createdBy: _by, ...facts } = deal;
  return {
    role: a.role, today, deal: facts,
    investee: { id: investee!.id, name: investee!.name, address: investee!.address, description: investee!.description },
    money, total: { ...total, pooled: stakes.length > 1, sharePct: total.deployed ? (money.deployed / total.deployed) * 100 : 0 },
    agreementRef: a.role === "investor" ? mine[0]?.agreementRef ?? null : null,
    margin: deal.buyPriceKobo && deal.sellPriceKobo ? margin(deal.buyPriceKobo, deal.sellPriceKobo) : null,
    next: deal.status === "closed" ? null : nextUp(metrics, milestones.map((m) => ({ ...m, achieved: m.state === "achieved" })), today),
    /** Principal recorded but not yet verified. Only Prudent sees it. */
    pendingPrincipal: staff ? repayments.filter((r) => r.status === "pending").reduce((n, r) => n + r.total.principal, 0) : 0,
    metrics, milestones, reports, repayments, alerts, recommendations, history, market, priceHistory,
    access: a.role === "investor" ? [] : stakes.map((s) => ({ stakeId: s.id, investor: s.investor, agreementRef: s.agreementRef, deployed: s.deployed, repaid: s.repaid, profit: s.profit, outstanding: s.deployed - s.repaid, endedAt: s.accessEndedAt })),
  };
}
export type DealView = Awaited<ReturnType<typeof dealView>>;

/** What Prudent has to do next. */
export async function workQueue(db: DB, a: Actor) {
  requireStaff(a);
  const who = await names(db), live = ne(t.deals.status, "closed");
  const base = { dealId: t.deals.id, reference: t.deals.reference, investee: t.organisations.name };
  const reports = await db.select({ ...base, id: t.reports.id, title: t.reports.title, status: t.reports.status, by: t.reports.preparedBy }).from(t.reports)
    .innerJoin(t.deals, eq(t.deals.id, t.reports.dealId)).innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId))
    .where(and(live, inArray(t.reports.status, ["draft", "submitted", "returned"]))).orderBy(asc(t.reports.createdAt));
  const repayments = await db.select({ ...base, id: t.repayments.id, by: t.repayments.recordedBy, amount: sql<string>`(select sum(principal_kobo + profit_kobo) from allocations where repayment_id = ${t.repayments.id})` }).from(t.repayments)
    .innerJoin(t.deals, eq(t.deals.id, t.repayments.dealId)).innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId)).where(and(live, eq(t.repayments.status, "pending")));
  const recommendations = await db.select({ ...base, id: t.recommendations.id, title: t.recommendations.action, by: t.recommendations.createdBy }).from(t.recommendations)
    .innerJoin(t.deals, eq(t.deals.id, t.recommendations.dealId)).innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId)).where(and(live, eq(t.recommendations.status, "draft")));
  const overdue = await db.select({ ...base, id: t.alerts.id, title: t.alerts.title, detail: t.alerts.detail }).from(t.alerts)
    .innerJoin(t.deals, eq(t.deals.id, t.alerts.dealId)).innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId)).where(and(live, eq(t.alerts.status, "open"), eq(t.alerts.audience, "prudent"))).orderBy(asc(t.deals.reference));
  const drafts = await db.select({ ...base, by: t.deals.createdBy }).from(t.deals).innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId)).where(eq(t.deals.status, "draft")).orderBy(asc(t.deals.reference));
  const named = <T extends { by: string }>(r: T) => ({ ...r, own: r.by === a.id, by: who.get(r.by)! });
  return { drafts: drafts.map(named), reports: reports.map(named), repayments: repayments.map((r) => named({ ...r, amount: Number(r.amount) })), recommendations: recommendations.map(named), overdue };
}

export async function organisations(db: DB, a: Actor, kind?: "investor" | "investee") {
  requireStaff(a);
  return db.select().from(t.organisations).where(kind ? eq(t.organisations.kind, kind) : undefined).orderBy(asc(t.organisations.name));
}
/** The deals one business or investor is part of. */
export async function dealsOf(db: DB, a: Actor, organisationId: string) {
  requireStaff(a);
  const theirs = db.select({ id: t.stakes.dealId }).from(t.stakes).where(eq(t.stakes.investorId, organisationId));
  return db.select({ id: t.deals.id, reference: t.deals.reference, status: t.deals.status, activity: t.deals.activity, investee: t.organisations.name }).from(t.deals)
    .innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId)).where(or(eq(t.deals.investeeId, organisationId), inArray(t.deals.id, theirs))).orderBy(asc(t.deals.reference));
}
/** The business's name, for the browser tab. Null when this person can't see the deal. */
export async function dealName(db: DB, a: Actor, dealId: string) {
  const [d] = await db.select({ name: t.organisations.name }).from(t.deals).innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId)).where(and(eq(t.deals.id, dealId), visibleDeals(db, a)));
  return d?.name ?? null;
}
export async function sourceHealth(db: DB, a: Actor) {
  requireStaff(a);
  const latest = new Map((await db.select({ source: t.prices.source, on: sql<string>`max(${t.prices.priceDate})::text` }).from(t.prices).groupBy(t.prices.source)).map((p) => [p.source, p.on]));
  return (await db.select().from(t.fetchLog).orderBy(asc(t.fetchLog.source))).map((s) => ({ ...s, latestOn: latest.get(s.source) ?? null }));
}
export async function activity(db: DB, a: Actor) { requireStaff(a); 
  return db.select({ id: t.auditLog.id, at: t.auditLog.at, actorName: t.auditLog.actorName, summary: t.auditLog.summary, dealId: t.auditLog.dealId, reference: t.deals.reference, investee: t.organisations.name })
    .from(t.auditLog).leftJoin(t.deals, eq(t.deals.id, t.auditLog.dealId)).leftJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId)).orderBy(desc(t.auditLog.at)).limit(200);
}

export const myNotifications = (db: DB, a: Actor) =>
  db.select({ id: t.notifications.id, title: t.notifications.title, tab: t.notifications.tab, dealId: t.notifications.dealId, readAt: t.notifications.readAt, createdAt: t.notifications.createdAt, investee: t.organisations.name })
    .from(t.notifications).innerJoin(t.deals, eq(t.deals.id, t.notifications.dealId)).innerJoin(t.organisations, eq(t.organisations.id, t.deals.investeeId))
    .where(and(eq(t.notifications.userId, a.id), visibleDeals(db, a))).orderBy(desc(t.notifications.createdAt)).limit(50);
export const unreadCount = async (db: DB, a: Actor) =>
  (await db.select({ n: sql<number>`count(*)::int` }).from(t.notifications).innerJoin(t.deals, eq(t.deals.id, t.notifications.dealId))
    .where(and(eq(t.notifications.userId, a.id), isNull(t.notifications.readAt), visibleDeals(db, a))))[0]!.n;
/** Marks one of the person's own notices as read and says where it leads. */
export async function openNotification(db: DB, a: Actor, id: string) {
  const [n] = await db.update(t.notifications).set({ readAt: sql`coalesce(${t.notifications.readAt}, now())` }).where(and(eq(t.notifications.id, id), eq(t.notifications.userId, a.id))).returning();
  if (!n) throw new AppError("Notification not found.", "not_found");
  return `/deals/${n.dealId}${n.tab === "overview" ? "" : `?tab=${n.tab}`}`;
}
export const markAllRead = (db: DB, a: Actor) =>
  db.update(t.notifications).set({ readAt: new Date() }).where(and(eq(t.notifications.userId, a.id), isNull(t.notifications.readAt)));
export async function logins(db: DB, a: Actor, organisationId: string) {
  requireStaff(a);
  return db.select({ id: t.users.id, name: t.users.name, email: t.users.email }).from(t.users).where(and(eq(t.users.organisationId, organisationId), eq(t.users.active, true)));
}
