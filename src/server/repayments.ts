import { and, eq, ne } from "drizzle-orm";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { defaultSplit, todayInLagos } from "@/domain/calc";
import { naira } from "@/domain/format";
import { reasons, repaymentInput } from "@/domain/schemas";
import { AppError, audit, lockDeal, notify, requireManager, requireStaff, type Actor } from "./core";
import { storeEvidence, type Upload } from "./evidence";
import { stakeMoney } from "./facts";

type Line = { stakeId: string; principalKobo: number; profitKobo: number };
async function ensureNotOverpaid(tx: DB, dealId: string, lines: Line[]) {
  const stakes = new Map((await stakeMoney(tx, [dealId])).map((s) => [s.id, s]));
  for (const l of lines) {
    const s = stakes.get(l.stakeId);
    if (!s) throw new AppError("That stake belongs to another deal.");
    const left = s.deployed - s.repaid;
    if (l.principalKobo > left) throw new AppError(`${s.investor} is only owed ${naira(left)} of principal.`);
  }
}

export async function recordRepayment(db: DB, a: Actor, dealId: string, input: unknown, files: Upload[]) {
  requireStaff(a);
  const v = repaymentInput.parse(input);
  if (v.paidOn > todayInLagos()) throw new AppError("The payment date can't be in the future.");
  if (!files.length) throw new AppError("Attach proof of the payment.");
  return db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const deal = await lockDeal(tx, dealId);
    if (deal.status !== "live") throw new AppError("Repayments can only be added to a live deal.");
    if ((await tx.select().from(t.repayments).where(and(eq(t.repayments.dealId, dealId), eq(t.repayments.reference, v.reference), ne(t.repayments.status, "returned")))).length) throw new AppError("A payment with this reference is already recorded.", "conflict");
    let lines: Line[];
    if (v.allocations) lines = v.allocations;
    else {
      const stakes = await stakeMoney(tx, [dealId]), split = defaultSplit(v.principalKobo, v.profitKobo, stakes.map((s) => ({ deployed: s.deployed, outstanding: s.deployed - s.repaid })));
      lines = stakes.map((s, i) => ({ stakeId: s.id, principalKobo: split[i]!.principal, profitKobo: split[i]!.profit }));
    }
    const total = (k: "principalKobo" | "profitKobo") => lines.reduce((sum, l) => sum + l[k], 0);
    if (total("principalKobo") !== v.principalKobo || total("profitKobo") !== v.profitKobo) throw new AppError("The investors' amounts must add up to the full payment.");
    await ensureNotOverpaid(tx, dealId, lines);
    const [row] = await tx.insert(t.repayments).values({ dealId, paidOn: v.paidOn, reference: v.reference, recordedBy: a.id }).returning();
    await tx.insert(t.allocations).values(lines.map((l) => ({ ...l, repaymentId: row!.id })));
    await storeEvidence(tx, a, dealId, { repaymentId: row!.id }, files);
    await audit(tx, a, { action: "repayment.recorded", summary: `Repayment recorded: ${naira(v.principalKobo)} principal, ${naira(v.profitKobo)} profit`, dealId, entityId: row!.id });
    await notify(tx, a, dealId, `${naira(v.principalKobo + v.profitKobo)} payment waiting for verification`, "managers", "money");
    return row!.id;
  });
}

async function lockPending(tx: DB, id: string) {
  const [found] = await tx.select().from(t.repayments).where(eq(t.repayments.id, id));
  if (!found) throw new AppError("Repayment not found.", "not_found");
  await lockDeal(tx, found.dealId);
  const [r] = await tx.select().from(t.repayments).where(eq(t.repayments.id, id));
  if (r!.status !== "pending") throw new AppError("This repayment has already been reviewed.", "conflict");
  return r!;
}

export async function verifyRepayment(db: DB, a: Actor, id: string) {
  requireManager(a);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const r = await lockPending(tx, id);
    const lines = await tx.select().from(t.allocations).where(eq(t.allocations.repaymentId, id));
    await ensureNotOverpaid(tx, r.dealId, lines);
    await tx.update(t.repayments).set({ status: "verified", verifiedBy: a.id, verifiedAt: new Date() }).where(eq(t.repayments.id, id));
    const principal = lines.reduce((s, l) => s + l.principalKobo, 0), profit = lines.reduce((s, l) => s + l.profitKobo, 0);
    await audit(tx, a, { action: "repayment.verified", summary: `Repayment ${r.recordedBy === a.id ? "recorded and verified" : "verified"}: ${naira(principal)} principal, ${naira(profit)} profit`, dealId: r.dealId, entityId: id, audience: "everyone" });
    await notify(tx, a, r.dealId, `${naira(principal + profit)} payment verified`, "everyone", "money");
  });
}

export async function returnRepayment(db: DB, a: Actor, id: string, note: string) {
  requireManager(a);
  const reason = reasons.reject.parse(note);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const r = await lockPending(tx, id);
    await tx.update(t.repayments).set({ status: "returned", returnNote: reason }).where(eq(t.repayments.id, id));
    await audit(tx, a, { action: "repayment.returned", summary: `Repayment rejected: ${reason}`, dealId: r.dealId, entityId: id });
    const lines = await tx.select().from(t.allocations).where(eq(t.allocations.repaymentId, id));
    await notify(tx, a, r.dealId, `${naira(lines.reduce((s, l) => s + l.principalKobo + l.profitKobo, 0))} payment rejected`, "prudent", "money");
  });
}
