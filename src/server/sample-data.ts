import type { DB } from "@/db";
import * as t from "@/db/schema";
import { hashPassword } from "./auth";
import type { Actor } from "./core";
import { activateDeal, createDeal, saveOrganisation } from "./deals";
import { createReport, publishReport, submitReport } from "./reports";
import { recordRepayment, verifyRepayment } from "./repayments";
import { draftRecommendation, publishRecommendation } from "./risk";
import { eq, gte, lt, sql } from "drizzle-orm";

/** Demo logins for fictional people. Change or remove them for any real use. */
export const DEMO_PASSWORD = "Harvest-Ledger-27";
export const DEMO_LOGINS = {
  agent: "agent@prudent.example", manager: "manager@prudent.example",
  investorA: "investor.a@example.com", investorB: "investor.b@example.com",
  alpha: "alpha@example.com", horizon: "horizon@example.com", meridian: "meridian@example.com",
};
const m = (naira: number) => Math.round(naira * 1e6 * 100); // millions of naira to kobo

/** A small, valid one-page PDF, so sample evidence can really be opened. */
export function samplePdf(lines: string[]): Buffer {
  const safe = lines.map((l) => l.replace(/[^\x20-\x7e]/g, " ").replace(/([\\()])/g, "\\$1"));
  const stream = `BT /F1 13 Tf 60 770 Td 22 TL ${safe.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let out = "%PDF-1.4\n"; const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
const proof = (filename: string, ...lines: string[]) => [{ filename, data: samplePdf(["SAMPLE DOCUMENT - FICTIONAL DATA", "", ...lines]) }];

/** Builds the brief's sample portfolio through the same functions the app uses, so every figure is calculated. */
export async function loadSampleData(db: DB, today?: string) {
  if ((await db.select({ id: t.users.id }).from(t.users).limit(1)).length) throw new Error("This database already has data.");
  const began = new Date(Date.now() - 1000);
  /** Moves everything just created back to when it would have happened, keeping its order, so the history reads like a real one. */
  const happenedOn = async (date: string) => {
    const moved = (c: unknown) => sql`${c} - (now() - ${`${date}T10:30:00Z`}::timestamptz)`;
    await db.update(t.auditLog).set({ at: moved(t.auditLog.at) }).where(gte(t.auditLog.at, began));
    for (const table of [t.notifications, t.reports, t.repayments, t.evidence, t.alerts, t.recommendations]) await db.update(table).set({ createdAt: moved(table.createdAt) }).where(gte(table.createdAt, began));
    await db.update(t.reports).set({ submittedAt: moved(t.reports.submittedAt) }).where(gte(t.reports.submittedAt, began));
    await db.update(t.reports).set({ publishedAt: moved(t.reports.publishedAt) }).where(gte(t.reports.publishedAt, began));
    await db.update(t.repayments).set({ verifiedAt: moved(t.repayments.verifiedAt) }).where(gte(t.repayments.verifiedAt, began));
    await db.update(t.recommendations).set({ publishedAt: moved(t.recommendations.publishedAt) }).where(gte(t.recommendations.publishedAt, began));
  };
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const addUser = async (name: string, email: string, role: Actor["role"], organisationId: string | null = null): Promise<Actor> => {
    const [u] = await db.insert(t.users).values({ name, email, role, organisationId, passwordHash }).returning();
    return { id: u!.id, name, role, organisationId };
  };
  const agent = await addUser("Ada Obi", DEMO_LOGINS.agent, "agent");
  const manager = await addUser("Tunde Bello", DEMO_LOGINS.manager, "manager");
  const org = (kind: "investor" | "investee", name: string, extra: object = {}) => saveOrganisation(db, agent, { kind, name, ...extra });
  const investorA = await org("investor", "Investor A"), investorB = await org("investor", "Investor B");
  const alpha = await org("investee", "Alpha Commodities", { sector: "commodity_trading", registrationNumber: "RC-000101", address: "Kano, Nigeria", description: "Buys sesame from farmer groups and sells it to exporters." });
  const horizon = await org("investee", "Horizon Trading", { sector: "agriculture", registrationNumber: "RC-000102", address: "Makurdi, Nigeria", description: "Buys and stores soybeans for local processors." });
  const meridian = await org("investee", "Meridian Minerals", { sector: "mining", registrationNumber: "RC-000103", address: "Nasarawa, Nigeria", description: "Mines and sells lithium ore." });
  const investorALogin = await addUser("Ngozi Eze", DEMO_LOGINS.investorA, "investor", investorA);
  const investorBLogin = await addUser("Sam Okoro", DEMO_LOGINS.investorB, "investor", investorB);
  const alphaLogin = await addUser("Musa Danladi", DEMO_LOGINS.alpha, "investee", alpha);
  await addUser("Grace Terver", DEMO_LOGINS.horizon, "investee", horizon);
  await addUser("Ibrahim Yusuf", DEMO_LOGINS.meridian, "investee", meridian);
  await happenedOn("2026-08-31");

  const target = (name: string, stage: string, expected: number, dueOn: string) => ({ name, stage, unit: "tonnes", expected, dueOn, limitPct: 10 });
  const ids = async (dealId: string) => ({
    metrics: await db.select().from(t.metrics).where(eq(t.metrics.dealId, dealId)),
    milestones: await db.select().from(t.milestones).where(eq(t.milestones.dealId, dealId)),
  });
  const publish = async (reportId: string) => { await submitReport(db, agent, reportId); await publishReport(db, manager, reportId, today); };
  const repay = async (dealId: string, paidOn: string, reference: string, amount: number) =>
    verifyRepayment(db, manager, await recordRepayment(db, agent, dealId, { paidOn, reference, principalKobo: m(amount), profitKobo: 0 }, proof("payment-advice.pdf", `Reference: ${reference}`, `Amount: NGN ${amount},000,000`, `Date: ${paidOn}`)));

  // Alpha: 80 of 100 tonnes verified against a 10% limit, so the alert is raised by the checks below.
  const alphaDeal = await createDeal(db, agent, {
    investeeId: alpha, sector: "commodity_trading", commodity: "sesame", activity: "Buy 100 tonnes of sesame from farmer groups and sell it to an exporter",
    startsOn: "2026-10-05", endsOn: "2027-02-26", repaymentTerms: "Principal repaid from sales, in full by 26 February 2027.",
    buyPriceKobo: m(1.75), sellPriceKobo: m(2.1), stakes: [{ investorId: investorA, amountKobo: m(100), agreementRef: "INV-A/2026/014" }],
    metrics: [target("Sesame bought", "obtain", 100, "2026-12-15"), target("Sesame sold", "sell", 100, "2027-02-12")],
    milestones: [{ title: "Funds received", dueOn: "2026-10-09" }, { title: "Warehouse space confirmed", dueOn: "2026-10-30" }, { title: "Export buyer signed", dueOn: "2027-01-15" }],
  });
  await activateDeal(db, manager, alphaDeal, "2026-10-05");
  await happenedOn("2026-10-05");
  let d = await ids(alphaDeal);
  const mile = (title: string, achieved: boolean) => ({ milestoneId: d.milestones.find((x) => x.title === title)!.id, achieved });
  const read = (name: string, value: number) => ({ metricId: d.metrics.find((x) => x.name === name)!.id, value });
  await repay(alphaDeal, "2026-12-04", "ALP-REP-001", 20);
  await happenedOn("2026-12-04");
  await publish(await createReport(db, agent, alphaDeal, {
    title: "Kano warehouse inspection", visitedOn: "2026-12-16", summary: "We weighed all the sesame in the Kano warehouse and checked it against the purchase receipts. 80 tonnes have been bought against a target of 100.",
    readings: [read("Sesame bought", 80)], milestones: [mile("Funds received", true), mile("Warehouse space confirmed", true)],
    observations: [{ level: "note", text: "Stock is dry, bagged and stored off the floor." }, { level: "concern", text: "Two farmer groups have not delivered their agreed volumes." }],
  }, proof("weighbridge-summary.pdf", "Site: Kano warehouse", "Date: 16 December 2026", "Total weighed: 80 tonnes of sesame")));
  await happenedOn("2026-12-16");
  const [shortfall] = await db.select().from(t.alerts).where(eq(t.alerts.dealId, alphaDeal));
  if (shortfall) await publishRecommendation(db, manager, await draftRecommendation(db, agent, { dealId: alphaDeal, alertId: shortfall.id, action: "Send Prudent a written explanation for the missing 20 tonnes and name the replacement suppliers.", owner: "investee", dueOn: "2027-01-08" }));
  await happenedOn("2026-12-17");

  // Horizon: on track, with a newer report waiting for a manager so the verification step can be tried.
  const horizonDeal = await createDeal(db, agent, {
    investeeId: horizon, sector: "agriculture", commodity: "soybeans", activity: "Buy 80 tonnes of soybeans at harvest, store them and sell to a local processor",
    startsOn: "2026-11-16", endsOn: "2027-04-30", repaymentTerms: "Principal repaid in one payment by 30 April 2027.",
    buyPriceKobo: m(0.56), sellPriceKobo: m(0.69), stakes: [{ investorId: investorA, amountKobo: m(50), agreementRef: "INV-A/2026/021" }],
    metrics: [target("Soybeans bought", "obtain", 80, "2027-01-29"), target("Soybeans sold", "sell", 80, "2027-04-16")],
    milestones: [{ title: "Funds received", dueOn: "2026-11-20" }, { title: "Processor contract signed", dueOn: "2027-02-12" }],
  });
  await activateDeal(db, manager, horizonDeal, "2026-11-16");
  await happenedOn("2026-11-16");
  d = await ids(horizonDeal);
  await publish(await createReport(db, agent, horizonDeal, {
    title: "Makurdi store visit", visitedOn: "2026-12-08", summary: "Buying has started. We counted 30 tonnes of soybeans in the Makurdi store, which matches the purchase records.",
    readings: [read("Soybeans bought", 30)], milestones: [mile("Funds received", true)], observations: [{ level: "note", text: "The store was fumigated in November." }],
  }, proof("stock-count.pdf", "Site: Makurdi store", "Date: 8 December 2026", "Counted: 30 tonnes of soybeans")));
  await happenedOn("2026-12-09");
  await submitReport(db, agent, await createReport(db, agent, horizonDeal, {
    title: "Makurdi follow-up count", visitedOn: "2026-12-22", summary: "Buying continues as planned. The store now holds 52 tonnes, with receipts for every delivery since the last visit.",
    readings: [read("Soybeans bought", 52)], milestones: [], observations: [],
  }, proof("stock-count-2.pdf", "Site: Makurdi store", "Date: 22 December 2026", "Counted: 52 tonnes of soybeans")));
  await happenedOn("2026-12-22");

  const meridianDeal = await createDeal(db, agent, {
    investeeId: meridian, sector: "mining", commodity: "lithium", activity: "Mine and sell 500 tonnes of lithium ore from the Nasarawa site",
    startsOn: "2026-09-01", endsOn: "2027-03-31", repaymentTerms: "Principal repaid in stages, in full by 31 March 2027.",
    stakes: [{ investorId: investorB, amountKobo: m(60), agreementRef: "INV-B/2026/007" }],
    metrics: [target("Ore mined", "obtain", 500, "2027-01-29"), target("Ore sold", "sell", 500, "2027-03-12")],
    milestones: [{ title: "Mining licence confirmed", dueOn: "2026-09-15" }, { title: "Crusher installed", dueOn: "2027-01-15" }],
  });
  await activateDeal(db, manager, meridianDeal, "2026-09-01");
  await happenedOn("2026-09-01");
  d = await ids(meridianDeal);
  await repay(meridianDeal, "2026-11-27", "MER-REP-001", 10);
  await happenedOn("2026-11-27");
  await publish(await createReport(db, agent, meridianDeal, {
    title: "Nasarawa site inspection", visitedOn: "2026-12-10", summary: "The site is active and the licence is valid. The stockpile survey and sales records support 320 tonnes mined so far.",
    readings: [read("Ore mined", 320)], milestones: [mile("Mining licence confirmed", true)], observations: [{ level: "note", text: "Safety equipment was in use across the site." }],
  }, proof("stockpile-survey.pdf", "Site: Nasarawa", "Date: 10 December 2026", "Mined to date: 320 tonnes")));
  await happenedOn("2026-12-11");
  await db.update(t.notifications).set({ readAt: sql`${t.notifications.createdAt} + interval '3 hours'` }).where(lt(t.notifications.createdAt, new Date("2026-12-09")));
  return { agent, manager, investorA: investorALogin, investorB: investorBLogin, alpha: alphaLogin, deals: { alpha: alphaDeal, horizon: horizonDeal, meridian: meridianDeal } };
}
