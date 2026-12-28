import { and, eq, isNull, sql } from "drizzle-orm";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { day, naira } from "@/domain/format";
import { dealInput, loginInput, organisationInput, stakeInput, termsInput } from "@/domain/schemas";
import { AppError, audit, lockDeal, notify, requireDeal, requireManager, requireStaff, type Actor } from "./core";
import { hashPassword } from "./auth";
import { stakeMoney } from "./facts";
import { runChecks } from "./risk";

export async function saveOrganisation(db: DB, a: Actor, input: unknown, id?: string) {
  requireStaff(a);
  const v = organisationInput.parse(input);
  if (v.registrationNumber) {
    const [same] = await db.select().from(t.organisations).where(eq(t.organisations.registrationNumber, v.registrationNumber));
    if (same && same.id !== id) throw new AppError(`${same.name} already uses this registration number.`, "conflict");
  }
  return db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const [before] = id ? await tx.select().from(t.organisations).where(and(eq(t.organisations.id, id), eq(t.organisations.kind, v.kind))) : [];
    if (id && !before) throw new AppError("Profile not found.", "not_found");
    const [row] = id ? await tx.update(t.organisations).set(v).where(eq(t.organisations.id, id)).returning() : await tx.insert(t.organisations).values(v).returning();
    await audit(tx, a, { action: id ? "organisation.updated" : "organisation.created", summary: `${id ? "Updated" : "Created"} ${v.kind} ${v.name}`, entityId: row!.id, details: { before, after: v } });
    return row!.id;
  });
}

export async function createLogin(db: DB, a: Actor, input: unknown) {
  requireManager(a);
  const v = loginInput.parse(input);
  const [org] = await db.select().from(t.organisations).where(eq(t.organisations.id, v.organisationId));
  if (!org) throw new AppError("Profile not found.", "not_found");
  if ((await db.select().from(t.users).where(eq(t.users.email, v.email))).length) throw new AppError("That email already has a login.", "conflict");
  const passwordHash = await hashPassword(v.password);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const [u] = await tx.insert(t.users).values({ name: v.name, email: v.email, passwordHash, role: org.kind, organisationId: org.id }).returning();
    await audit(tx, a, { action: "login.created", summary: `Created a login for ${v.name} at ${org.name}`, entityId: u!.id });
  });
}

async function requireOrganisation(db: DB, id: string, kind: "investor" | "investee") {
  const [org] = await db.select().from(t.organisations).where(and(eq(t.organisations.id, id), eq(t.organisations.kind, kind)));
  if (!org) throw new AppError(`Choose a valid ${kind}.`);
  return org;
}

export async function createDeal(db: DB, a: Actor, input: unknown) {
  requireStaff(a);
  const { stakes, metrics, milestones, ...fields } = dealInput.parse(input);
  const investee = await requireOrganisation(db, fields.investeeId, "investee");
  for (const s of stakes) await requireOrganisation(db, s.investorId, "investor");
  return db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    await tx.execute(sql`select pg_advisory_xact_lock(74001)`);
    const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.deals);
    const reference = `PM-${String(n!.n + 1).padStart(4, "0")}`;
    const [deal] = await tx.insert(t.deals).values({ ...fields, reference, createdBy: a.id }).returning();
    const dealId = deal!.id;
    await tx.insert(t.stakes).values(stakes.map((s) => ({ ...s, dealId })));
    await tx.insert(t.metrics).values(metrics.map((m) => ({ ...m, dealId })));
    if (milestones.length) await tx.insert(t.milestones).values(milestones.map((m) => ({ ...m, dealId })));
    await audit(tx, a, { action: "deal.created", summary: `Deal ${reference} created for ${investee.name}`, dealId, entityId: dealId, audience: "everyone" });
    return dealId;
  });
}

/** From this point the investee and investors can see the deal, and alerts start running. Only a manager can open that access. */
export async function activateDeal(db: DB, a: Actor, dealId: string, today?: string) {
  requireManager(a);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const deal = await lockDeal(tx, dealId);
    if (deal.status !== "draft") throw new AppError("This deal is already live.", "conflict");
    if (!(await tx.select().from(t.stakes).where(eq(t.stakes.dealId, dealId))).length) throw new AppError("Add an investor before making the deal live.");
    await tx.update(t.deals).set({ status: "live" }).where(eq(t.deals.id, dealId));
    await audit(tx, a, { action: "deal.live", summary: "Monitoring started and access was opened", dealId, entityId: dealId, audience: "everyone" });
    await notify(tx, a, dealId, "Monitoring has started", "everyone");
    await runChecks(tx, dealId, today);
  });
}

type Terms = ReturnType<typeof termsInput.parse>;
const price = (k?: number | null) => (k ? `${naira(k)} a tonne` : "none");
const termText: { [K in keyof Terms]-?: (v: Terms[K]) => string } = {
  activity: String, startsOn: day, endsOn: day, repaymentTerms: String, buyPriceKobo: price, sellPriceKobo: price, priceAlertPct: (n) => `${n}%`,
};
const termName: Record<keyof Terms, string> = {
  activity: "Activity", startsOn: "Start date", endsOn: "End date", repaymentTerms: "Repayment terms", buyPriceKobo: "Planned buying price", sellPriceKobo: "Planned selling price", priceAlertPct: "Price alert limit",
};
/** Agents can change terms while a deal is being set up. Once it is live, only a manager can. */
export async function updateDeal(db: DB, a: Actor, dealId: string, input: unknown) {
  requireStaff(a);
  const v = termsInput.parse(input);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const before = await lockDeal(tx, dealId);
    if (before.status === "closed") throw new AppError("A closed deal can't be changed.", "conflict");
    if (before.status === "live") requireManager(a);
    await tx.update(t.deals).set(v).where(eq(t.deals.id, dealId));
    const changed = (Object.keys(v) as (keyof typeof v)[]).filter((k) => (before[k] ?? null) !== (v[k] ?? null));
    if (!changed.length) return;
    await audit(tx, a, { action: "deal.updated", summary: `Terms changed. ${changed.map((k) => { const show = termText[k] as (v: unknown) => string; return `${termName[k]}: ${show(before[k])} → ${show(v[k])}`; }).join(". ")}`, dealId, entityId: dealId, audience: "everyone", details: Object.fromEntries(changed.map((k) => [k, { before: before[k], after: v[k] }])) });
    if (before.status === "live") await notify(tx, a, dealId, `Terms changed: ${changed.map((k) => termName[k].toLowerCase()).join(", ")}`, "everyone");
    await runChecks(tx, dealId);
  });
}

export async function addStake(db: DB, a: Actor, dealId: string, input: unknown) {
  requireManager(a);
  const v = stakeInput.parse(input);
  const org = await requireOrganisation(db, v.investorId, "investor");
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const deal = await lockDeal(tx, dealId);
    if (deal.status === "closed") throw new AppError("This deal is closed.", "conflict");
    if ((await tx.select().from(t.stakes).where(and(eq(t.stakes.dealId, dealId), eq(t.stakes.investorId, v.investorId)))).length) throw new AppError(`${org.name} already has a stake in this deal.`, "conflict");
    const [row] = await tx.insert(t.stakes).values({ ...v, dealId }).returning();
    // Internal only: other investors must not learn who joined.
    await audit(tx, a, { action: "stake.added", summary: `${org.name} added to the deal`, dealId, entityId: row!.id, details: v });
    if (deal.status === "live") await notify(tx, a, dealId, "You now have access to this deal", { organisationId: v.investorId });
  });
}

/** Investors can lose access only once they have been repaid, and only Prudent can end it. */
export async function endAccess(db: DB, a: Actor, stakeId: string) {
  requireManager(a);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const [found] = await tx.select().from(t.stakes).where(eq(t.stakes.id, stakeId));
    if (!found) throw new AppError("Stake not found.", "not_found");
    await lockDeal(tx, found.dealId);
    const stake = (await stakeMoney(tx, [found.dealId])).find((s) => s.id === stakeId)!;
    if (stake.deployed - stake.repaid > 0) throw new AppError(`${stake.investor}'s access is required by contract until its principal is fully repaid.`, "forbidden");
    await tx.update(t.stakes).set({ accessEndedAt: new Date() }).where(and(eq(t.stakes.id, stakeId), isNull(t.stakes.accessEndedAt)));
    await audit(tx, a, { action: "access.ended", summary: `${stake.investor}'s access ended after full repayment`, dealId: found.dealId, entityId: stakeId });
  });
}

export async function closeDeal(db: DB, a: Actor, dealId: string) {
  requireManager(a);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const deal = await lockDeal(tx, dealId);
    if (deal.status !== "live") throw new AppError("Only a live deal can be closed.", "conflict");
    if ((await stakeMoney(tx, [dealId])).some((s) => s.deployed > s.repaid)) throw new AppError("Principal is still outstanding, so the deal can't be closed.");
    const waiting = [
      ...await tx.select({ id: t.reports.id }).from(t.reports).where(and(eq(t.reports.dealId, dealId), eq(t.reports.status, "submitted"))),
      ...await tx.select({ id: t.repayments.id }).from(t.repayments).where(and(eq(t.repayments.dealId, dealId), eq(t.repayments.status, "pending")))];
    if (waiting.length) throw new AppError("A report or payment is still waiting for verification. Verify it or send it back first.", "conflict");
    await tx.update(t.alerts).set({ status: "resolved", conditionActive: false, resolvedAt: new Date(), resolvedBy: a.id, resolutionNote: "The deal closed after full repayment." }).where(and(eq(t.alerts.dealId, dealId), eq(t.alerts.status, "open")));
    await tx.update(t.deals).set({ status: "closed" }).where(eq(t.deals.id, dealId));
    await audit(tx, a, { action: "deal.closed", summary: "Deal closed after full repayment", dealId, entityId: dealId, audience: "everyone" });
    await notify(tx, a, dealId, "Deal closed: all principal repaid", "everyone");
  });
}
export { requireDeal };
