"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { z, ZodError } from "zod";
import { getDb, type DB } from "@/db";
import * as s from "@/domain/schemas";
import { signIn, signOut } from "@/server/auth";
import { AppError, type Actor } from "@/server/core";
import * as deals from "@/server/deals";
import type { Upload } from "@/server/evidence";
import { refreshPrices } from "@/server/prices";
import { markAllRead, openNotification } from "@/server/queries";
import { removePushDevice, savePushDevice, sendPushes } from "@/server/push";
import * as repayments from "@/server/repayments";
import * as reports from "@/server/reports";
import * as risk from "@/server/risk";
import { COOKIE, requireActor } from "@/server/session";

export type Result = { error?: string } | void;
type Id = z.input<typeof s.byId>;
type Reason = { id: string; reason: string };

const uploads = (files: File[]): Promise<Upload[]> => Promise.all(files.map(async (f) => ({ filename: f.name, data: Buffer.from(await f.arrayBuffer()) })));
async function guarded(work: () => Promise<unknown>): Promise<Result> {
  try { await work(); } catch (e) {
    unstable_rethrow(e);
    if (e instanceof AppError) return { error: e.message };
    if (e instanceof ZodError) return { error: e.issues[0]?.message ?? "Check the form and try again." };
    console.error(e);
    return { error: "That didn't save. Try again, and contact Prudent if it keeps happening." };
  }
}
/** Every signed-in action goes through here. It loads the person from their session, never from the form, and re-checks the form with the same rules the browser used. */
const act = <S extends z.ZodType>(rules: S, input: unknown, work: (db: DB, a: Actor, v: z.output<S>) => Promise<unknown>) => guarded(async () => {
  const a = await requireActor(), v = rules.parse(input);
  revalidatePath("/", "layout"); // first, because work may end in a redirect; the menu badge must update then too
  const db = await getDb();
  after(() => sendPushes(db).catch((e) => console.error("Push failed", e))); // also before work, for the same reason
  await work(db, a, v);
});

export async function login(input: z.input<typeof s.signInForm>): Promise<Result> {
  return guarded(async () => {
    const v = s.signInForm.parse(input), { token, expiresAt } = await signIn(await getDb(), v.email, v.password);
    (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt });
    redirect("/");
  });
}
export async function logout() {
  const jar = await cookies(), token = jar.get(COOKIE)?.value;
  if (token) await signOut(await getDb(), token);
  jar.delete(COOKIE);
  redirect("/login");
}

/* Profiles */
export async function saveOrganisation(input: z.input<typeof s.organisationForm>) {
  return act(s.organisationForm, input, async (db, a, { id, ...v }) => { redirect(`/organisations/${await deals.saveOrganisation(db, a, v, id)}`); });
}
export async function createLogin(input: z.input<typeof s.loginInput>) { return act(s.loginInput, input, (db, a, v) => deals.createLogin(db, a, v)); }

/* Deals */
export async function createDeal(input: z.input<typeof s.dealForm>) { return act(s.dealForm, input, async (db, a, v) => { redirect(`/deals/${await deals.createDeal(db, a, v)}`); }); }
export async function updateDeal(input: z.input<typeof s.termsForm>) { return act(s.termsForm, input, async (db, a, v) => { await deals.updateDeal(db, a, v.id, v.terms); redirect(`/deals/${v.id}`); }); }
export async function addStake(input: z.input<typeof s.stakeForm>) { return act(s.stakeForm, input, (db, a, v) => deals.addStake(db, a, v.dealId, v.stake)); }
export async function goLive(input: Id) { return act(s.byId, input, (db, a, v) => deals.activateDeal(db, a, v.id)); }
export async function closeDeal(input: Id) { return act(s.byId, input, (db, a, v) => deals.closeDeal(db, a, v.id)); }
export async function endAccess(input: Id) { return act(s.byId, input, (db, a, v) => deals.endAccess(db, a, v.id)); }

/* Reports */
export async function saveReport(input: z.input<typeof s.reportForm>) {
  return act(s.reportForm, input, async (db, a, v) => {
    const files = await uploads(v.files);
    const saved = v.id ? (await reports.updateReport(db, a, v.id, v.content, files, v.remove), v.id) : await reports.createReport(db, a, v.dealId, v.content, files);
    if (v.intent === "submit") await reports.submitReport(db, a, saved);
    redirect(`/deals/${v.dealId}?tab=reports`);
  });
}
export async function submitReport(input: Id) { return act(s.byId, input, (db, a, v) => reports.submitReport(db, a, v.id)); }
export async function publishReport(input: Id) { return act(s.byId, input, (db, a, v) => reports.publishReport(db, a, v.id)); }
export async function returnReport(input: Reason) { return act(s.reasonForm("sendBack"), input, (db, a, v) => reports.returnReport(db, a, v.id, v.reason)); }
export async function amendReport(dealId: string, input: Reason) {
  return act(s.reasonForm("correct"), input, async (db, a, v) => { redirect(`/deals/${z.uuid().parse(dealId)}/report?id=${await reports.amendReport(db, a, v.id, v.reason)}`); });
}

/* Repayments */
export async function recordRepayment(input: z.input<typeof s.repaymentForm>) {
  return act(s.repaymentForm, input, async (db, a, v) => { await repayments.recordRepayment(db, a, v.dealId, v.payment, await uploads(v.files)); redirect(`/deals/${v.dealId}?tab=money`); });
}
export async function verifyRepayment(input: Id) { return act(s.byId, input, (db, a, v) => repayments.verifyRepayment(db, a, v.id)); }
export async function returnRepayment(input: Reason) { return act(s.reasonForm("reject"), input, (db, a, v) => repayments.returnRepayment(db, a, v.id, v.reason)); }

/* Alerts and advice */
export async function raiseAlert(input: z.input<typeof s.alertInput>) { return act(s.alertInput, input, (db, a, v) => risk.raiseAlert(db, a, v)); }
export async function resolveAlert(input: Reason) { return act(s.reasonForm("closeAlert"), input, (db, a, v) => risk.resolveAlert(db, a, { alertId: v.id, note: v.reason })); }
export async function draftRecommendation(input: z.input<typeof s.recommendationInput>) { return act(s.recommendationInput, input, (db, a, v) => risk.draftRecommendation(db, a, v)); }
export async function publishRecommendation(input: Id) { return act(s.byId, input, (db, a, v) => risk.publishRecommendation(db, a, v.id)); }
export async function completeRecommendation(input: Id) { return act(s.byId, input, (db, a, v) => risk.completeRecommendation(db, a, v.id)); }

/* Notifications and prices */
export async function openNotice(input: Id) { return act(s.byId, input, async (db, a, v) => { redirect(await openNotification(db, a, v.id)); }); }
export async function markRead() { return act(z.undefined(), undefined, (db, a) => markAllRead(db, a)); }
/** These two skip `act`: they change nothing on the page, so there is nothing to refresh. */
export async function savePush(input: z.input<typeof s.pushInput>) {
  return guarded(async () => { const a = await requireActor(); await savePushDevice(await getDb(), a, (await cookies()).get(COOKIE)!.value, input); });
}
export async function stopPush(input: { endpoint: string }) {
  return guarded(async () => { const a = await requireActor(); await removePushDevice(await getDb(), a, s.pushInput.shape.endpoint.parse(input.endpoint)); });
}
export async function updatePrices() {
  return act(z.undefined(), undefined, async (db, a) => { if (a.role !== "agent" && a.role !== "manager") throw new AppError("Only Prudent staff can do this.", "forbidden"); await refreshPrices(db); });
}
