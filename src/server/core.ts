import { and, eq, exists, isNull, ne, sql, type SQL } from "drizzle-orm";
import type { DB } from "@/db";
import * as t from "@/db/schema";

export type Role = "agent" | "manager" | "investor" | "investee";
export type Actor = { id: string; name: string; role: Role; organisationId: string | null };

/** An error whose message is safe and useful to show to the user. */
export class AppError extends Error {
  constructor(message: string, readonly code: "invalid" | "forbidden" | "not_found" | "conflict" = "invalid") { super(message); }
}
export const isStaff = (a: Actor) => a.role === "agent" || a.role === "manager";
export function requireStaff(a: Actor) { if (!isStaff(a)) throw new AppError("Only Prudent staff can do this.", "forbidden"); }
export function requireManager(a: Actor) { if (a.role !== "manager") throw new AppError("Only a Prudent manager can do this.", "forbidden"); }

/** The single rule for which deals a person can see. Every deal read goes through it. */
export function visibleDeals(db: DB, a: Actor): SQL | undefined {
  if (isStaff(a)) return undefined;
  if (!a.organisationId) return sql`false`;
  if (a.role === "investee") return and(ne(t.deals.status, "draft"), eq(t.deals.investeeId, a.organisationId));
  return and(ne(t.deals.status, "draft"), exists(
    db.select({ one: sql`1` }).from(t.stakes).where(and(
      eq(t.stakes.dealId, t.deals.id), eq(t.stakes.investorId, a.organisationId), isNull(t.stakes.accessEndedAt)))));
}

/** Says "not found" for someone else's deal too, so its existence isn't revealed. */
export async function requireDeal(db: DB, a: Actor, dealId: string) {
  const [deal] = await db.select().from(t.deals).where(and(eq(t.deals.id, dealId), visibleDeals(db, a)));
  if (!deal) throw new AppError("Deal not found.", "not_found");
  return deal;
}

/** Locks the deal until the transaction ends, so two people can't change its money or alerts at once. */
export async function lockDeal(tx: DB, dealId: string) {
  const [deal] = await tx.select().from(t.deals).where(eq(t.deals.id, dealId)).for("update");
  if (!deal) throw new AppError("Deal not found.", "not_found");
  return deal;
}

export async function audit(tx: DB, actor: Actor | null, e: {
  action: string; summary: string; dealId?: string; entityId?: string; audience?: "everyone" | "prudent"; details?: unknown;
}) {
  await tx.insert(t.auditLog).values({
    actorId: actor?.id ?? null, actorName: actor?.name ?? "Prudent Monitoring (automatic)",
    action: e.action, summary: e.summary, dealId: e.dealId, entityId: e.entityId,
    audience: e.audience ?? "prudent", details: e.details,
  });
}

type Tab = "overview" | "reports" | "money";
/** Tells everyone who can see the deal, Prudent staff, only managers, or one organisation. `actor` did it, so they aren't told. */
export async function notify(tx: DB, actor: Actor | null, dealId: string, title: string, audience: "everyone" | "prudent" | "managers" | { organisationId: string }, tab: Tab = "overview") {
  const staff = sql`${t.users.role} in ('agent','manager')`;
  const who = typeof audience === "object" ? eq(t.users.organisationId, audience.organisationId) : audience === "managers" ? eq(t.users.role, "manager") : audience === "prudent" ? staff : sql`(${staff}
    or ${t.users.organisationId} = (select investee_id from deals where id = ${dealId})
    or ${t.users.organisationId} in (select investor_id from stakes where deal_id = ${dealId} and access_ended_at is null))`;
  const people = await tx.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.active, true), who, actor ? ne(t.users.id, actor.id) : undefined));
  if (people.length) await tx.insert(t.notifications).values(people.map((p) => ({ userId: p.id, dealId, title, tab })));
}
