import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { openLocal, type DB } from "@/db";
import * as t from "@/db/schema";
import { actorFromToken, signIn } from "@/server/auth";
import { addStake, createDeal, activateDeal, closeDeal, createLogin, endAccess, saveOrganisation, updateDeal } from "@/server/deals";
import { readEvidence } from "@/server/evidence";
import { dealView, myNotifications, openNotification, organisations, portfolio, unreadCount, workQueue } from "@/server/queries";
import { amendReport, createReport, publishReport, returnReport, submitReport, updateReport } from "@/server/reports";
import { recordRepayment, returnRepayment, verifyRepayment } from "@/server/repayments";
import { completeRecommendation, draftRecommendation, publishRecommendation, raiseAlert, resolveAlert, runChecks } from "@/server/risk";
import { DEMO_LOGINS, DEMO_PASSWORD, loadSampleData, samplePdf } from "@/server/sample-data";

const TODAY = "2026-12-27", M = 1e8; // one million naira in kobo
const file = () => [{ filename: "proof.pdf", data: samplePdf(["Test"]) }];
let db: DB, client: PGlite, snapshot: Blob, s: Awaited<ReturnType<typeof loadSampleData>>;
// Build the sample data once, then give every test its own untouched copy.
beforeAll(async () => {
  const base = await openLocal();
  s = await loadSampleData(base, TODAY);
  const source = (base as unknown as { $client: PGlite }).$client;
  snapshot = await source.dumpDataDir("none");
  await source.close();
});
beforeEach(async () => { client = new PGlite({ loadDataDir: snapshot }); db = drizzle(client, { schema: t }) as unknown as DB; });
afterEach(() => client.close());

const content = (metricId: string, value: number) => ({ title: "Site visit", visitedOn: "2026-12-20", summary: "Counted everything on site.", readings: [{ metricId, value }] });
const alphaMetric = async () => (await dealView(db, s.manager, s.deals.alpha, TODAY)).metrics.find((m) => m.name === "Sesame bought")!;

describe("sample figures from the brief", () => {
  it("calculates exposure of ₦130m for Investor A and ₦50m for Investor B", async () => {
    expect((await portfolio(db, s.investorA, TODAY)).totals).toMatchObject({ deployed: 150 * M, repaid: 20 * M, outstanding: 130 * M });
    expect((await portfolio(db, s.investorB, TODAY)).totals).toMatchObject({ deployed: 60 * M, repaid: 10 * M, outstanding: 50 * M });
  });
  it("raises only the 20% shortfall alert for Investor A, with Prudent's advice", async () => {
    const { alerts } = await portfolio(db, s.investorA, TODAY);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ title: "Sesame bought is 20% below target", outstanding: 80 * M });
    expect(alerts[0]!.recommendation).toMatchObject({ owner: "investee", dueOn: "2027-01-08", status: "published" });
    expect(alerts[0]!.recommendation!.action).toContain("missing 20 tonnes");
  });
});

it("completes the brief's 8-step workflow", async () => {
  const investee = await saveOrganisation(db, s.agent, { kind: "investee", name: "Test Farms", sector: "agriculture" });
  const dealId = await createDeal(db, s.agent, {
    investeeId: investee, sector: "agriculture", activity: "Grow and sell maize", startsOn: "2026-10-01", endsOn: "2027-03-01", repaymentTerms: "By 1 March 2027",
    stakes: [{ investorId: s.investorB.organisationId, amountKobo: 40 * M, agreementRef: "T-1" }],
    metrics: [{ name: "Harvested", stage: "obtain", unit: "tonnes", expected: 50, dueOn: "2026-12-01", limitPct: 10 }], milestones: [],
  });
  await expect(dealView(db, s.investorB, dealId)).rejects.toThrow("not found"); // still being set up
  await activateDeal(db, s.manager, dealId, "2026-10-01");
  const metricId = (await dealView(db, s.agent, dealId, TODAY)).metrics[0]!.id;

  const reportId = await createReport(db, s.agent, dealId, content(metricId, 35), file());
  await submitReport(db, s.agent, reportId);
  let seen = await dealView(db, s.investorB, dealId, TODAY);
  expect(seen.metrics[0]!.value).toBeNull();
  expect(seen.reports).toHaveLength(0);

  await publishReport(db, s.manager, reportId, TODAY);
  const order = (await dealView(db, s.investorB, dealId, TODAY)).history.map((h) => h.summary);
  expect(order.findIndex((h) => h.startsWith("Alert raised"))).toBeLessThan(order.findIndex((h) => h.startsWith("Report verified")));
  seen = await dealView(db, s.investorB, dealId, TODAY);
  expect(seen.metrics[0]).toMatchObject({ value: 35, state: "deviation", deviationPct: 30 });
  expect(seen.alerts.map((a) => a.title)).toEqual(["Harvested is 30% below target"]);

  const rec = await draftRecommendation(db, s.agent, { dealId, alertId: seen.alerts[0]!.id, action: "Harvest the remaining plots.", owner: "investee" });
  expect((await dealView(db, s.investorB, dealId, TODAY)).recommendations).toHaveLength(0);
  await publishRecommendation(db, s.manager, rec);
  await createLogin(db, s.manager, { organisationId: investee, name: "Test Farmer", email: "farm@example.com", password: "a-long-test-password" });
  const farmer = (await actorFromToken(db, (await signIn(db, "farm@example.com", "a-long-test-password")).token))!;
  for (const person of [s.investorB, farmer]) expect((await dealView(db, person, dealId, TODAY)).recommendations).toHaveLength(1);
  await completeRecommendation(db, s.manager, rec);

  const pay = await recordRepayment(db, s.agent, dealId, { paidOn: "2026-12-20", reference: "T-PAY", principalKobo: 25 * M, profitKobo: 5 * M }, file());
  expect((await dealView(db, s.investorB, dealId, TODAY)).money.outstanding).toBe(40 * M);
  await verifyRepayment(db, s.manager, pay);
  expect((await dealView(db, s.investorB, dealId, TODAY)).money).toEqual({ deployed: 40 * M, repaid: 25 * M, profit: 5 * M, outstanding: 15 * M });
  expect((await dealView(db, farmer, dealId, TODAY)).history.map((h) => h.summary).join("|")).toMatch(/verified and published.*Monitoring started.*created/);
});

describe("who can see what", () => {
  it("keeps investors and investees out of each other's deals", async () => {
    await expect(dealView(db, s.investorB, s.deals.alpha)).rejects.toThrow("not found");
    await expect(dealView(db, s.alpha, s.deals.horizon)).rejects.toThrow("not found");
    expect((await portfolio(db, s.alpha, TODAY)).deals.map((d) => d.investee)).toEqual(["Alpha Commodities"]);
    expect((await myNotifications(db, s.investorB)).every((n) => n.investee === "Meridian Minerals")).toBe(true);
  });
  it("hides unpublished reports, their evidence and the history of drafts", async () => {
    const v = await dealView(db, s.investorA, s.deals.horizon, TODAY);
    expect(v.reports.map((r) => r.title)).toEqual(["Makurdi store visit"]);
    expect(v.metrics.find((m) => m.name === "Soybeans bought")!.value).toBe(30);
    expect(JSON.stringify(v)).not.toContain("follow-up");
    const draft = (await dealView(db, s.agent, s.deals.horizon, TODAY)).reports.find((r) => r.status === "submitted")!;
    await expect(readEvidence(db, s.investorA, draft.evidence[0]!.id)).rejects.toThrow("not found");
    await expect(readEvidence(db, s.investorB, v.reports[0]!.evidence[0]!.id)).rejects.toThrow("not found");
    expect((await readEvidence(db, s.investorA, v.reports[0]!.evidence[0]!.id)).mime).toBe("application/pdf");
  });
  it("stops everyone but Prudent from changing records, and agents from verifying", async () => {
    const metric = await alphaMetric(), pending = (await workQueue(db, s.manager)).reports.find((r) => r.status === "submitted")!.id;
    for (const person of [s.investorA, s.alpha]) {
      await expect(createReport(db, person, s.deals.alpha, content(metric.id, 100), file())).rejects.toThrow("Only Prudent");
      await expect(recordRepayment(db, person, s.deals.alpha, {}, file())).rejects.toThrow("Only Prudent");
      await expect(publishReport(db, person, pending)).rejects.toThrow("manager");
      await expect(organisations(db, person)).rejects.toThrow("Only Prudent");
    }
    await expect(publishReport(db, s.agent, pending)).rejects.toThrow("manager");
    await expect(raiseAlert(db, s.agent, {})).rejects.toThrow("manager");
  });
  it("won't end an investor's access while principal is owed, whoever asks", async () => {
    const stake = (await dealView(db, s.alpha, s.deals.alpha, TODAY)).access[0]!;
    await expect(endAccess(db, s.alpha, stake.stakeId)).rejects.toThrow("manager");
    await expect(endAccess(db, s.manager, stake.stakeId)).rejects.toThrow("required by contract");
    await verifyRepayment(db, s.manager, await recordRepayment(db, s.agent, s.deals.alpha, { paidOn: "2026-12-26", reference: "FINAL", principalKobo: 80 * M, profitKobo: 0 }, file()));
    await endAccess(db, s.manager, stake.stakeId);
    await expect(dealView(db, s.investorA, s.deals.alpha)).rejects.toThrow("not found");
  });
});

describe("reports", () => {
  it("lets a manager verify their own report and says so", async () => {
    const id = await createReport(db, s.manager, s.deals.alpha, content((await alphaMetric()).id, 85), file());
    await submitReport(db, s.manager, id);
    await publishReport(db, s.manager, id, TODAY);
    const v = await dealView(db, s.investorA, s.deals.alpha, TODAY);
    expect(v.reports.find((r) => r.id === id)!.selfVerified).toBe(true);
    expect(v.history.some((h) => h.summary.startsWith("Report prepared, verified and published"))).toBe(true);
  });
  it("needs evidence, and can be sent back and fixed", async () => {
    const metric = await alphaMetric(), id = await createReport(db, s.agent, s.deals.alpha, content(metric.id, 85));
    await expect(submitReport(db, s.agent, id)).rejects.toThrow("evidence");
    await updateReport(db, s.agent, id, content(metric.id, 86), file());
    await submitReport(db, s.agent, id);
    await returnReport(db, s.manager, id, "Add the weighbridge slip");
    await updateReport(db, s.agent, id, content(metric.id, 87), file());
    await submitReport(db, s.agent, id);
    await publishReport(db, s.manager, id, TODAY);
    await expect(updateReport(db, s.agent, id, content(metric.id, 99))).rejects.toThrow("new version");
    expect((await alphaMetric()).value).toBe(87);
  });
  it("corrects a published report with a new version, keeping the old one", async () => {
    const original = (await dealView(db, s.agent, s.deals.alpha, TODAY)).reports[0]!, metric = await alphaMetric();
    const v2 = await amendReport(db, s.agent, original.id, "A delivery was missed in the count");
    await updateReport(db, s.agent, v2, { ...content(metric.id, 95), visitedOn: original.visitedOn });
    expect((await alphaMetric()).value).toBe(80);
    await submitReport(db, s.agent, v2);
    await publishReport(db, s.manager, v2, TODAY);
    const v = await dealView(db, s.investorA, s.deals.alpha, TODAY);
    expect(v.reports.map((r) => [r.version, r.status])).toEqual([[2, "published"], [1, "superseded"]]);
    expect(v.metrics.find((m) => m.id === metric.id)!.value).toBe(95);
    expect(v.alerts[0]).toMatchObject({ status: "resolved", closedBy: null });
  });
  it("rejects files that aren't what they claim to be", async () => {
    await expect(createReport(db, s.agent, s.deals.alpha, content((await alphaMetric()).id, 1), [{ filename: "photo.jpg", data: Buffer.from("<script>") }])).rejects.toThrow("isn't supported");
  });
});

describe("alerts", () => {
  const open = () => db.select().from(t.alerts).where(and(eq(t.alerts.dealId, s.deals.alpha), eq(t.alerts.status, "open")));
  const check = (today = TODAY) => db.transaction((tx) => runChecks(tx as unknown as DB, s.deals.alpha, today));
  it("doesn't repeat an alert or its notification", async () => {
    const before = (await myNotifications(db, s.investorA)).length;
    await check(); await check();
    expect(await open()).toHaveLength(1);
    expect((await myNotifications(db, s.investorA)).length).toBe(before);
  });
  it("keeps a manager's decision until the facts change", async () => {
    await resolveAlert(db, s.manager, { alertId: (await open())[0]!.id, note: "Replacement stock agreed" });
    await check();
    expect(await open()).toHaveLength(0);
    const id = await createReport(db, s.agent, s.deals.alpha, content((await alphaMetric()).id, 70), file());
    await submitReport(db, s.agent, id); await publishReport(db, s.manager, id, TODAY);
    expect((await open())[0]!.title).toContain("30%");
  });
  it("tells only Prudent when a target is due but unverified", async () => {
    await check("2027-02-20");
    expect((await workQueue(db, s.manager)).overdue.map((o) => o.title)).toContain("Verification overdue: Sesame sold");
    expect((await dealView(db, s.investorA, s.deals.alpha, "2027-02-20")).alerts.some((a) => a.title.includes("overdue"))).toBe(false);
  });
  it("warns when a live market price falls too far, but not when it is outdated", async () => {
    const { horizon } = s.deals, prices = (date: string) => [
      { commodity: "soybeans", source: "yahoo_soy", priceDate: date, perTonne: 400, currency: "USD" }, { commodity: "usd_ngn", source: "exchange_rate", priceDate: date, perTonne: 1400, currency: "NGN" }];
    const run = () => db.transaction((tx) => runChecks(tx as unknown as DB, horizon, TODAY));
    await db.insert(t.prices).values(prices("2026-11-01")); await run();
    expect((await dealView(db, s.investorA, horizon, TODAY)).alerts).toHaveLength(0);
    expect((await dealView(db, s.investorA, horizon, TODAY)).market!.outdated).toBe(true);
    await db.insert(t.prices).values(prices("2026-12-24")); await run();
    expect((await dealView(db, s.investorA, horizon, TODAY)).alerts[0]!.title).toBe("Market price is 18.8% below the planned selling price");
    // Losing the live price says nothing about the risk, so the alert stays open.
    await db.transaction((tx) => runChecks(tx as unknown as DB, horizon, "2027-01-20"));
    expect((await dealView(db, s.investorA, horizon, "2027-01-20")).alerts[0]).toMatchObject({ kind: "price", status: "open" });
  });
  it("says so when a shortfall gets clearly worse, but not for small changes", async () => {
    const metric = await alphaMetric(), worse = async () => (await myNotifications(db, s.investorA)).filter((n) => n.title.startsWith("Risk alert got worse")).map((n) => n.title);
    const publish = async (value: number) => { const id = await createReport(db, s.agent, s.deals.alpha, content(metric.id, value), file()); await submitReport(db, s.agent, id); await publishReport(db, s.manager, id, TODAY); };
    await publish(78); expect(await worse()).toEqual([]);
    await publish(40); expect(await worse()).toEqual(["Risk alert got worse: Sesame bought is 60% below target"]);
  });
  it("still shows advice on an open alert after it is marked as done", async () => {
    await completeRecommendation(db, s.manager, (await dealView(db, s.manager, s.deals.alpha, TODAY)).recommendations[0]!.id);
    expect((await portfolio(db, s.investorA, TODAY)).alerts[0]!.recommendation!.status).toBe("done");
  });
});

describe("closing a deal", () => {
  it("waits for pending work, then settles its alerts and leaves everyone's lists", async () => {
    const id = s.deals.alpha, pay = (reference: string, principalKobo: number, profitKobo: number) => recordRepayment(db, s.agent, id, { paidOn: "2026-12-26", reference, principalKobo, profitKobo }, file());
    await expect(closeDeal(db, s.manager, id)).rejects.toThrow("still outstanding");
    await verifyRepayment(db, s.manager, await pay("FINAL", 80 * M, 0));
    const profit = await pay("PROFIT", 0, 5 * M);
    await expect(closeDeal(db, s.manager, id)).rejects.toThrow("waiting for verification");
    await verifyRepayment(db, s.manager, profit);
    await closeDeal(db, s.manager, id);
    const v = await dealView(db, s.investorA, id, TODAY), home = await portfolio(db, s.investorA, TODAY);
    expect(v.alerts.every((a) => a.status === "resolved")).toBe(true);
    expect(v.next).toBeNull();
    expect(home.alerts).toHaveLength(0);
    expect(home.deals.find((d) => d.id === id)).toMatchObject({ status: "closed", openAlerts: 0 });
    await expect(raiseAlert(db, s.manager, { dealId: id, title: "Too late", detail: "Already closed" })).rejects.toThrow("live deal");
  });
});

describe("what comes next", () => {
  it("names the nearest step that is still to come", async () => {
    const [alpha, horizon] = (await portfolio(db, s.investorA, TODAY)).deals;
    expect(alpha!.next).toMatchObject({ what: "Export buyer signed", amount: null, dueOn: "2027-01-15" });
    expect(horizon!.progress!.name).toBe("Soybeans bought");
    expect(horizon!.next!.what).toBe("Processor contract signed");
  });
});

describe("pooled deals", () => {
  it("splits principal by what each investor is still owed", async () => {
    await addStake(db, s.manager, s.deals.alpha, { investorId: s.investorB.organisationId, amountKobo: 100 * M, agreementRef: "P-9" });
    expect((await myNotifications(db, s.investorB)).filter((n) => n.dealId === s.deals.alpha).map((n) => n.title)).toEqual(["You now have access to this deal"]);
    expect((await myNotifications(db, s.investorA)).some((n) => n.title.includes("access"))).toBe(false);
    // A is owed 80m of 100m and B all of 100m, so paying everything off must work.
    await verifyRepayment(db, s.manager, await recordRepayment(db, s.agent, s.deals.alpha, { paidOn: "2026-12-26", reference: "ALL", principalKobo: 180 * M, profitKobo: 0 }, file()));
    expect((await dealView(db, s.manager, s.deals.alpha, TODAY)).access.map((x) => x.outstanding)).toEqual([0, 0]);
  });
  it("shows each investor their share and the total, never the other investor", async () => {
    const investeeId = (await organisations(db, s.agent, "investee"))[0]!.id;
    const dealId = await createDeal(db, s.agent, {
      investeeId, sector: "general_commerce", activity: "Restock a wholesale shop", startsOn: "2026-10-01", endsOn: "2027-03-01", repaymentTerms: "By March 2027",
      stakes: [{ investorId: s.investorA.organisationId, amountKobo: 150 * M, agreementRef: "P-1" }],
      metrics: [{ name: "Stock bought", stage: "obtain", unit: "naira", expected: 350e6, dueOn: "2027-01-01", limitPct: 10 }], milestones: [],
    });
    await activateDeal(db, s.manager, dealId);
    await addStake(db, s.manager, dealId, { investorId: s.investorB.organisationId, amountKobo: 200 * M, agreementRef: "P-2" });
    const id = await recordRepayment(db, s.agent, dealId, { paidOn: "2026-12-20", reference: "POOL-1", principalKobo: 70 * M, profitKobo: 0 }, file());
    await verifyRepayment(db, s.manager, id);
    const v = await dealView(db, s.investorA, dealId, TODAY);
    expect(v.money).toMatchObject({ deployed: 150 * M, repaid: 30 * M, outstanding: 120 * M });
    expect(v.total).toMatchObject({ deployed: 350 * M, outstanding: 280 * M, pooled: true });
    expect(v.repayments[0]).toMatchObject({ principal: 30 * M, total: { principal: 70 * M }, evidence: [], reference: null });
    const leaked = JSON.stringify(v);
    for (const secret of ["Investor B", "P-2", s.investorB.organisationId!]) expect(leaked).not.toContain(secret);
    const staffFile = (await dealView(db, s.agent, dealId, TODAY)).repayments[0]!.evidence[0]!.id;
    await expect(readEvidence(db, s.investorA, staffFile)).rejects.toThrow("not found");
  });
});

describe("setting up a deal", () => {
  it("lets an agent prepare it, but only a manager go live, add investors or change live terms", async () => {
    const investeeId = (await organisations(db, s.agent, "investee"))[0]!.id, denied = "Only a Prudent manager";
    const terms = { activity: "Restock a shop", startsOn: "2026-10-01", endsOn: "2027-03-01", repaymentTerms: "By March 2027", priceAlertPct: 10 };
    const dealId = await createDeal(db, s.agent, { ...terms, investeeId, sector: "general_commerce", stakes: [{ investorId: s.investorA.organisationId, amountKobo: 10 * M, agreementRef: "S-1" }],
      metrics: [{ name: "Stock bought", stage: "obtain", unit: "naira", expected: 10e6, dueOn: "2027-01-01", limitPct: 10 }], milestones: [] });
    const second = { investorId: s.investorB.organisationId, amountKobo: 5 * M, agreementRef: "S-2" };
    await updateDeal(db, s.agent, dealId, { ...terms, endsOn: "2027-04-01" }); // still being set up
    expect((await workQueue(db, s.manager)).drafts).toMatchObject([{ dealId, own: false }]);
    await expect(activateDeal(db, s.agent, dealId, TODAY)).rejects.toThrow(denied);
    await expect(addStake(db, s.agent, dealId, second)).rejects.toThrow(denied);
    await expect(dealView(db, s.investorA, dealId)).rejects.toThrow("not found");
    await activateDeal(db, s.manager, dealId, TODAY);
    expect((await workQueue(db, s.manager)).drafts).toEqual([]);
    await expect(updateDeal(db, s.agent, dealId, terms)).rejects.toThrow(denied);
    await expect(addStake(db, s.agent, dealId, second)).rejects.toThrow(denied);
    const { deal, access } = await dealView(db, s.manager, dealId, TODAY);
    expect(deal.endsOn).toBe("2027-04-01"); expect(access).toHaveLength(1);
  });
});

describe("repayments and sign-in", () => {
  it("rejects overpayment, uneven splits and duplicate references", async () => {
    const stakeId = (await dealView(db, s.agent, s.deals.alpha, TODAY)).access[0]!.stakeId, p = { paidOn: "2026-12-20", principalKobo: 10 * M, profitKobo: 0 };
    await expect(recordRepayment(db, s.agent, s.deals.alpha, { ...p, reference: "OVER", principalKobo: 81 * M }, file())).rejects.toThrow("only owed ₦80,000,000");
    await expect(recordRepayment(db, s.agent, s.deals.alpha, { ...p, reference: "SPLIT", allocations: [{ stakeId, principalKobo: 9 * M, profitKobo: 0 }] }, file())).rejects.toThrow("add up");
    await expect(recordRepayment(db, s.agent, s.deals.alpha, { ...p, reference: "ALP-REP-001" }, file())).rejects.toThrow("already recorded");
    const id = await recordRepayment(db, s.agent, s.deals.alpha, { ...p, reference: "RETRY" }, file());
    await returnRepayment(db, s.manager, id, "Wrong amount");
    await recordRepayment(db, s.agent, s.deals.alpha, { ...p, reference: "RETRY" }, file());
  });
  it("records what changed when deal terms are edited", async () => {
    const { deal } = await dealView(db, s.agent, s.deals.alpha, TODAY);
    await updateDeal(db, s.manager, deal.id, { ...deal, endsOn: "2027-03-31" });
    const [row] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, "deal.updated"));
    expect(row!.summary).toBe("Terms changed. End date: 26 Feb 2027 → 31 Mar 2027");
    expect(row!.details).toEqual({ endsOn: { before: "2027-02-26", after: "2027-03-31" } });
  });
  it("signs in with the right password only, and locks after repeated failures", async () => {
    expect((await actorFromToken(db, (await signIn(db, DEMO_LOGINS.manager, DEMO_PASSWORD)).token))!.role).toBe("manager");
    expect(await actorFromToken(db, "made-up")).toBeNull();
    for (let i = 0; i < 10; i++) await expect(signIn(db, DEMO_LOGINS.agent, "wrong")).rejects.toThrow("incorrect");
    await expect(signIn(db, DEMO_LOGINS.agent, DEMO_PASSWORD)).rejects.toThrow("Too many attempts");
  });
});

describe("notifications", () => {
  const titles = async (a: typeof s.agent) => (await myNotifications(db, a)).map((n) => n.title);
  it("tells managers, not the agent who did it, and opens the right tab", async () => {
    const id = await createReport(db, s.agent, s.deals.alpha, { ...content((await alphaMetric()).id, 85), title: "Bell test" }, file());
    await submitReport(db, s.agent, id);
    expect(await titles(s.agent)).not.toContain("Ready to verify: Bell test");
    expect((await myNotifications(db, s.manager)).find((n) => n.title === "Ready to verify: Bell test")?.tab).toBe("reports");
    await publishReport(db, s.manager, id, TODAY);
    expect(await titles(s.manager)).not.toContain("New report: Bell test");
    expect(await titles(s.agent)).toContain("New report: Bell test");
    expect(await titles(s.investorA)).toContain("New report: Bell test");
  });
  it("tells the agent when a report is sent back, and nobody outside Prudent", async () => {
    const id = await createReport(db, s.agent, s.deals.alpha, { ...content((await alphaMetric()).id, 85), title: "Bell test" }, file());
    await submitReport(db, s.agent, id);
    await returnReport(db, s.manager, id, "Recount the bags");
    expect(await titles(s.agent)).toContain("Report sent back: Bell test");
    expect(await titles(s.investorA)).not.toContain("Report sent back: Bell test");
  });
  it("marks only the person's own notice as read when it is opened", async () => {
    const [mine] = await myNotifications(db, s.investorA), before = await unreadCount(db, s.investorA);
    await expect(openNotification(db, s.investorB, mine!.id)).rejects.toThrow("not found");
    expect(await openNotification(db, s.investorA, mine!.id)).toContain(`/deals/${mine!.dealId}`);
    expect(await unreadCount(db, s.investorA)).toBe(before - 1);
  });
  it("doesn't count unread notices for a deal the investor can no longer open", async () => {
    const all = await unreadCount(db, s.investorA), alpha = (await myNotifications(db, s.investorA)).filter((n) => n.dealId === s.deals.alpha && !n.readAt).length;
    await db.update(t.stakes).set({ accessEndedAt: new Date() }).where(and(eq(t.stakes.dealId, s.deals.alpha), eq(t.stakes.investorId, s.investorA.organisationId!)));
    expect(await unreadCount(db, s.investorA)).toBe(all - alpha);
  });
});
