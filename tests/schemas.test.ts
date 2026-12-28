import { describe, expect, it } from "vitest";
import { organisationInput, repaymentForm, reportForm, termsForm } from "@/domain/schemas";

const id = "7f1b6f0e-5d0a-4c58-9a55-0f2b8f1d2c3a";
const problems = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) => Object.fromEntries((r.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));
const report = { dealId: id, intent: "draft" as const, title: "Site visit", visitedOn: "2026-12-01", summary: "Counted the stock.", milestones: [], notes: "", concerns: "", files: [], remove: [], existing: 0 };
const terms = { id, activity: "Buy sesame", startsOn: "2026-10-01", endsOn: "2027-02-01", repaymentTerms: "Repaid from sales", buyPrice: "", sellPrice: "", priceAlertPct: "10" };

describe("optional fields say what is wrong", () => {
  it("a reading can be blank, a number, or gets a clear message", () => {
    expect(reportForm.parse({ ...report, readings: [{ metricId: id, value: "" }] }).content.readings).toEqual([]);
    expect(reportForm.parse({ ...report, readings: [{ metricId: id, value: "1,250.5" }] }).content.readings).toEqual([{ metricId: id, value: 1250.5 }]);
    expect(problems(reportForm.safeParse({ ...report, readings: [{ metricId: id, value: "60x" }] }))).toEqual({ "readings.0.value": "Enter a number, or leave this blank." });
    expect(problems(reportForm.safeParse({ ...report, readings: [{ metricId: id, value: "-1" }] }))).toEqual({ "readings.0.value": "Values can't be negative." });
  });
  it("problems inside a list are reported on the field people can see", () => {
    const files = [new File(["x"], "notes.txt", { type: "text/plain" })];
    expect(problems(reportForm.safeParse({ ...report, readings: [], files, notes: "Dry store\nok" }))).toEqual({ files: "Use PDF, JPG, PNG or WebP files.", notes: "Write a little more for each point." });
  });
  it("prices, payments, emails and sectors", () => {
    expect(termsForm.parse(terms).terms).toMatchObject({ buyPriceKobo: null, sellPriceKobo: null });
    expect(termsForm.parse({ ...terms, buyPrice: "₦1,200,000.50" }).terms.buyPriceKobo).toBe(120000050);
    expect(problems(termsForm.safeParse({ ...terms, buyPrice: "abc", sellPrice: "0" }))).toEqual({ buyPrice: "Enter the amount as a number.", sellPrice: "Enter an amount above zero." });
    const pay = { dealId: id, principal: "x", profit: "1.005", paidOn: "2026-12-01", reference: "REF-1", custom: false, allocations: [], files: [new File(["%PDF"], "a.pdf", { type: "application/pdf" })] };
    expect(problems(repaymentForm.safeParse(pay))).toEqual({ principal: "Enter the amount as a number.", profit: "Use at most two decimal places." });
    const org = { kind: "investee" as const, name: "Alpha" };
    expect(organisationInput.parse({ ...org, contactEmail: "", sector: "" })).toMatchObject({ contactEmail: null, sector: null });
    expect(problems(organisationInput.safeParse({ ...org, contactEmail: "nope", sector: "nope" }))).toEqual({ contactEmail: "Enter a valid email.", sector: "Choose a sector." });
  });
});
