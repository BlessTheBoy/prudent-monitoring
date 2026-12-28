import { and, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { todayInLagos } from "@/domain/calc";
import { reasons, reportInput } from "@/domain/schemas";
import { AppError, audit, lockDeal, notify, requireManager, requireStaff, type Actor } from "./core";
import { storeEvidence, type Upload } from "./evidence";
import { runChecks } from "./risk";

type Content = z.infer<typeof reportInput>;

async function writeContent(tx: DB, dealId: string, reportId: string, v: Content) {
  const metricIds = v.readings.map((r) => r.metricId), milestoneIds = v.milestones.map((m) => m.milestoneId);
  const own = async (table: typeof t.metrics | typeof t.milestones, ids: string[]) => !ids.length ||
    (await tx.select({ id: table.id }).from(table).where(and(eq(table.dealId, dealId), inArray(table.id, ids)))).length === new Set(ids).size;
  if (!(await own(t.metrics, metricIds)) || !(await own(t.milestones, milestoneIds))) throw new AppError("The report refers to a target from another deal.");
  await tx.delete(t.readings).where(eq(t.readings.reportId, reportId));
  await tx.delete(t.milestoneChecks).where(eq(t.milestoneChecks.reportId, reportId));
  await tx.delete(t.observations).where(eq(t.observations.reportId, reportId));
  if (v.readings.length) await tx.insert(t.readings).values(v.readings.map((r) => ({ ...r, reportId })));
  if (v.milestones.length) await tx.insert(t.milestoneChecks).values(v.milestones.map((m) => ({ ...m, reportId })));
  if (v.observations.length) await tx.insert(t.observations).values(v.observations.map((o) => ({ ...o, reportId })));
}
function parseContent(input: unknown) {
  const v = reportInput.parse(input);
  if (v.visitedOn > todayInLagos()) throw new AppError("The visit date can't be in the future.");
  return v;
}

export async function createReport(db: DB, a: Actor, dealId: string, input: unknown, files: Upload[] = []) {
  requireStaff(a);
  const v = parseContent(input);
  return db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const deal = await lockDeal(tx, dealId);
    if (deal.status !== "live") throw new AppError("Reports can only be added to a live deal.");
    const id = crypto.randomUUID();
    await tx.insert(t.reports).values({ id, seriesId: id, dealId, title: v.title, visitedOn: v.visitedOn, summary: v.summary, preparedBy: a.id });
    await writeContent(tx, dealId, id, v);
    await storeEvidence(tx, a, dealId, { reportId: id }, files);
    await audit(tx, a, { action: "report.created", summary: `Report prepared: ${v.title}`, dealId, entityId: id });
    return id;
  });
}

/** Always the deal first, then the report, so two people working at once can't block each other. */
async function lockReport(tx: DB, id: string) {
  const [found] = await tx.select({ dealId: t.reports.dealId }).from(t.reports).where(eq(t.reports.id, id));
  if (!found) throw new AppError("Report not found.", "not_found");
  if ((await lockDeal(tx, found.dealId)).status === "closed") throw new AppError("This deal is closed, so its reports can't change.", "conflict");
  const [r] = await tx.select().from(t.reports).where(eq(t.reports.id, id)).for("update");
  return r!;
}

export async function updateReport(db: DB, a: Actor, id: string, input: unknown, files: Upload[] = [], removeEvidence: string[] = []) {
  requireStaff(a);
  const v = parseContent(input);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const r = await lockReport(tx, id);
    if (r.status !== "draft" && r.status !== "returned") throw new AppError("Only drafts can be edited. Correct a published report by creating a new version.", "conflict");
    await tx.update(t.reports).set({ title: v.title, visitedOn: v.visitedOn, summary: v.summary }).where(eq(t.reports.id, id));
    await writeContent(tx, r.dealId, id, v);
    if (removeEvidence.length) await tx.delete(t.evidence).where(and(eq(t.evidence.reportId, id), inArray(t.evidence.id, removeEvidence)));
    await storeEvidence(tx, a, r.dealId, { reportId: id }, files);
    await audit(tx, a, { action: "report.edited", summary: `Draft edited: ${v.title}`, dealId: r.dealId, entityId: id });
  });
}

export async function submitReport(db: DB, a: Actor, id: string) {
  requireStaff(a);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const r = await lockReport(tx, id);
    if (r.status !== "draft" && r.status !== "returned") throw new AppError("This report has already been submitted.", "conflict");
    const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.evidence).where(eq(t.evidence.reportId, id));
    if (!n!.n) throw new AppError("Attach at least one piece of evidence before submitting.");
    await tx.update(t.reports).set({ status: "submitted", submittedAt: new Date(), returnNote: null }).where(eq(t.reports.id, id));
    await audit(tx, a, { action: "report.submitted", summary: `Report submitted for verification: ${r.title}`, dealId: r.dealId, entityId: id });
    await notify(tx, a, r.dealId, `Ready to verify: ${r.title}`, "managers", "reports");
  });
}

export async function returnReport(db: DB, a: Actor, id: string, note: string) {
  requireManager(a);
  const reason = reasons.sendBack.parse(note);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const r = await lockReport(tx, id);
    if (r.status !== "submitted") throw new AppError("Only a submitted report can be sent back.", "conflict");
    await tx.update(t.reports).set({ status: "returned", returnNote: reason }).where(eq(t.reports.id, id));
    await audit(tx, a, { action: "report.returned", summary: `Report sent back: ${r.title}. ${reason}`, dealId: r.dealId, entityId: id });
    await notify(tx, a, r.dealId, `Report sent back: ${r.title}`, "prudent", "reports");
  });
}

/** Verifies and publishes in one step, then re-checks the deal's alerts in the same transaction. */
export async function publishReport(db: DB, a: Actor, id: string, today?: string) {
  requireManager(a);
  await db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const r = await lockReport(tx, id);
    if (r.status !== "submitted") throw new AppError("Only a submitted report can be published.", "conflict");
    await tx.update(t.reports).set({ status: "superseded" }).where(and(eq(t.reports.seriesId, r.seriesId), eq(t.reports.status, "published")));
    await tx.update(t.reports).set({ status: "published", verifiedBy: a.id, publishedAt: new Date() }).where(eq(t.reports.id, id));
    const self = r.preparedBy === a.id;
    await audit(tx, a, {
      action: "report.published", dealId: r.dealId, entityId: id, audience: "everyone", details: { version: r.version, selfVerified: self },
      summary: `Report ${self ? "prepared, verified" : "verified"} and published: ${r.title}${r.version > 1 ? ` (version ${r.version}: ${r.amendmentReason})` : ""}`,
    });
    await notify(tx, a, r.dealId, r.version > 1 ? `Report corrected: ${r.title}` : `New report: ${r.title}`, "everyone", "reports");
    await runChecks(tx, r.dealId, today);
  });
}

/** Starts a corrected version as a draft. The published version stays in force until the new one is verified. */
export async function amendReport(db: DB, a: Actor, id: string, reason: string) {
  requireStaff(a);
  const why = reasons.correct.parse(reason);
  return db.transaction(async (_tx) => {
    const tx = _tx as unknown as DB;
    const r = await lockReport(tx, id);
    if (r.status !== "published") throw new AppError("Only the current published version can be corrected.", "conflict");
    const newer = await tx.select().from(t.reports).where(and(eq(t.reports.seriesId, r.seriesId), eq(t.reports.version, r.version + 1)));
    if (newer.length) throw new AppError("A corrected version is already being prepared.", "conflict");
    const reportId = crypto.randomUUID();
    await tx.insert(t.reports).values({ id: reportId, dealId: r.dealId, seriesId: r.seriesId, version: r.version + 1, title: r.title, visitedOn: r.visitedOn, summary: r.summary, amendmentReason: why, preparedBy: a.id });
    await writeContent(tx, r.dealId, reportId, {
      title: r.title, visitedOn: r.visitedOn, summary: r.summary,
      readings: await tx.select({ metricId: t.readings.metricId, value: t.readings.value }).from(t.readings).where(eq(t.readings.reportId, id)),
      milestones: await tx.select({ milestoneId: t.milestoneChecks.milestoneId, achieved: t.milestoneChecks.achieved }).from(t.milestoneChecks).where(eq(t.milestoneChecks.reportId, id)),
      observations: await tx.select({ level: t.observations.level, text: t.observations.text }).from(t.observations).where(eq(t.observations.reportId, id)),
    });
    const files = await tx.select().from(t.evidence).where(eq(t.evidence.reportId, id));
    if (files.length) await tx.insert(t.evidence).values(files.map(({ id: _old, ...f }) => ({ ...f, reportId })));
    await audit(tx, a, { action: "report.amending", summary: `Correction started: ${r.title}. ${why}`, dealId: r.dealId, entityId: reportId });
    return reportId;
  });
}
