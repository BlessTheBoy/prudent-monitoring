/** Every validation rule in one place. Forms check with these as people type; the server checks again with the same ones. */
import { z } from "zod";
import { todayInLagos } from "./calc";
import { COMMODITIES, SECTORS } from "./catalog";

/* Small pieces */
const name = z.string().trim().min(2, "Enter a name.").max(120, "Use 120 characters or fewer.");
const optionalText = z.string().trim().max(500, "Use 500 characters or fewer.").transform((s) => s || null).nullish();
const date = z.iso.date("Enter a valid date.");
const id = z.uuid();
/** Blank is fine; anything else must pass the rule. (A plain union would lose the rule's own message.) */
const blankOr = <T, B>(rule: z.ZodType<T, string>, blank: B) => z.string().transform((s, ctx): T | B => {
  if (!s.trim()) return blank;
  const r = rule.safeParse(s);
  if (r.success) return r.data;
  for (const { message } of r.error.issues) ctx.addIssue({ code: "custom", message });
  return z.NEVER;
});
const sentence = (max: number, ask: string) => z.string().trim().min(3, ask).max(max, `Use ${max.toLocaleString("en-US")} characters or fewer.`);
const sector = z.enum(Object.keys(SECTORS) as [string], "Choose a sector.");
const commodity = z.enum(Object.keys(COMMODITIES) as [string], "Choose a commodity.");
const email = z.email("Enter a valid email.");
const percent = z.number().min(0, "Use a percentage from 0 to 100.").max(100, "Use a percentage from 0 to 100.");
const positiveKobo = z.number().int().positive("Enter an amount above zero.").max(1e15, "That amount is too large.");
const anyKobo = z.number().int().min(0, "Amounts can't be negative.").max(1e15, "That amount is too large.");

/* What people type, turned into numbers */
export const typedNumber = (s: string) => (s.trim() ? Number(s.replace(/[,\s₦]/g, "")) : NaN);
/** For live previews: anything unfinished counts as zero. */
export const toKobo = (s: string) => { const n = typedNumber(s); return n > 0 && Number.isFinite(n) ? Math.round(n * 100) : 0; };
const numberText = (message: string) => z.string().transform((s, ctx) => {
  const n = typedNumber(s);
  if (Number.isFinite(n)) return n;
  ctx.addIssue({ code: "custom", message });
  return z.NEVER;
});
const moneyText = (message = "Enter an amount.") => numberText(message).transform((n, ctx) => {
  const k = Math.round(n * 100);
  if (Math.abs(n * 100 - k) <= 1e-4) return k;
  ctx.addIssue({ code: "custom", message: "Use at most two decimal places." });
  return z.NEVER;
});
const optionalMoney = blankOr(moneyText("Enter the amount as a number.").pipe(positiveKobo), null);
const moneyOrZero = blankOr(moneyText("Enter the amount as a number.").pipe(anyKobo), 0);

/* Files */
export const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const MAX_FILE_BYTES = 3_500_000;
// Problems belong to the whole list, not one row of it, so that the field can show them.
const files = z.array(z.file())
  .refine((all) => all.every((f) => (FILE_TYPES as readonly string[]).includes(f.type)), "Use PDF, JPG, PNG or WebP files.")
  .refine((all) => all.reduce((n, f) => n + f.size, 0) <= MAX_FILE_BYTES, "Files must total 3.5 MB or less.");

/* Sign in and profiles */
export const signInForm = z.object({ email, password: z.string().min(1, "Enter your password.") });
export const organisationInput = z.object({
  kind: z.enum(["investor", "investee"]), name, sector: blankOr(sector, null).nullish(),
  registrationNumber: optionalText, contactEmail: blankOr(email, null).nullish(), address: optionalText, description: optionalText,
});
export const organisationForm = organisationInput.extend({ id: id.optional() });
export const loginInput = z.object({
  organisationId: id, name, email: email.transform((e) => e.toLowerCase()),
  password: z.string().min(10, "Use at least 10 characters.").max(200, "Use 200 characters or fewer."),
});

/* Deals */
const agreementRef = z.string().trim().min(2, "Enter the agreement reference.").max(120, "Use 120 characters or fewer.");
const investorId = z.uuid("Choose an investor.");
const metricShape = { name, stage: z.enum(["obtain", "hold", "sell"]), unit: z.string().trim().min(1, "Enter a unit.").max(30, "Use 30 characters or fewer."), dueOn: date, badDirection: z.enum(["below", "above"]) };
const expected = z.number().positive("Targets must be above zero.").max(1e13, "That target is too large.");
const milestoneInput = z.object({ title: name, dueOn: date });
const termsShape = {
  activity: z.string().trim().min(5, "Describe the commercial activity.").max(500, "Use 500 characters or fewer."), startsOn: date, endsOn: date,
  repaymentTerms: z.string().trim().min(5, "Describe the repayment terms.").max(1000, "Use 1,000 characters or fewer."),
};
type Rule<T> = [check: (v: T) => boolean, problem: { message: string; path: string[] }];
const inOrder = [(v: { startsOn: string; endsOn: string }) => v.endsOn >= v.startsOn, { message: "The end date can't be before the start date.", path: ["endsOn"] }] satisfies Rule<{ startsOn: string; endsOn: string }>;
const oneStakeEach = [(v: { stakes: { investorId: string }[] }) => new Set(v.stakes.map((s) => s.investorId)).size === v.stakes.length, { message: "Each investor can only be added once.", path: ["stakes"] }] satisfies Rule<{ stakes: { investorId: string }[] }>;

export const stakeInput = z.object({ investorId, amountKobo: positiveKobo, agreementRef });
const termsFields = z.object({ ...termsShape, buyPriceKobo: positiveKobo.nullish(), sellPriceKobo: positiveKobo.nullish(), priceAlertPct: percent.default(10) });
export const termsInput = termsFields.refine(...inOrder);
export const dealInput = termsFields.extend({
  investeeId: z.uuid("Choose an investee."), sector, commodity: commodity.nullish(),
  stakes: z.array(stakeInput).min(1, "A deal needs at least one investor."),
  metrics: z.array(z.object({ ...metricShape, badDirection: metricShape.badDirection.default("below"), expected, limitPct: percent })).min(1, "Add at least one target."),
  milestones: z.array(milestoneInput),
}).refine(...inOrder).refine(...oneStakeEach);

const stakeRow = z.object({ investorId, amount: moneyText().pipe(positiveKobo), agreementRef });
const asStake = ({ amount, ...s }: z.output<typeof stakeRow>) => ({ ...s, amountKobo: amount });
export const stakeForm = stakeRow.extend({ dealId: id }).transform(({ dealId, ...s }) => ({ dealId, stake: asStake(s) }));

const termsText = z.object({ ...termsShape, buyPrice: optionalMoney, sellPrice: optionalMoney, priceAlertPct: numberText("Enter a percentage.").pipe(percent) });
const asTerms = <T extends { buyPrice: number | null; sellPrice: number | null }>({ buyPrice, sellPrice, ...t }: T) => ({ ...t, buyPriceKobo: buyPrice, sellPriceKobo: sellPrice });
export const termsForm = termsText.extend({ id }).refine(...inOrder).transform(({ id, ...t }) => ({ id, terms: asTerms(t) }));
export const dealForm = termsText.extend({
  investeeId: z.uuid("Choose an investee."), sector, commodity: blankOr(commodity, null),
  stakes: z.array(stakeRow).min(1, "A deal needs at least one investor."),
  metrics: z.array(z.object({ ...metricShape, expected: numberText("Enter the target.").pipe(expected), limitPct: numberText("Enter a percentage.").pipe(percent) })).min(1, "Add at least one target."),
  // An untouched row is ignored; a half-filled one is not.
  milestones: z.array(z.object({ title: z.string().trim(), dueOn: z.string() }).superRefine((m, ctx) => {
    if (m.title || m.dueOn) for (const i of milestoneInput.safeParse(m).error?.issues ?? []) ctx.addIssue({ code: "custom", message: i.message, path: i.path });
  })),
}).refine(...inOrder).refine(...oneStakeEach)
  .transform(({ stakes, milestones, ...d }) => ({ ...asTerms(d), stakes: stakes.map(asStake), milestones: milestones.filter((m) => m.title || m.dueOn) }));

/* Reports */
export const reportInput = z.object({
  title: z.string().trim().min(3, "Enter a title.").max(160, "Use 160 characters or fewer."), visitedOn: z.iso.date("Enter the visit date."),
  summary: z.string().trim().min(10, "Summarise what you found, in at least 10 characters.").max(5000, "Use 5,000 characters or fewer."),
  readings: z.array(z.object({ metricId: id, value: z.number().min(0, "Values can't be negative.").max(1e13, "That value is too large.") })).default([]),
  milestones: z.array(z.object({ milestoneId: id, achieved: z.boolean() })).default([]),
  observations: z.array(z.object({ level: z.enum(["note", "concern"]), text: z.string().trim().min(3, "Write a little more for each point.").max(1000, "Keep each point to 1,000 characters.") })).default([]),
});
const lines = z.string().transform((s, ctx) => {
  const all = s.split("\n").map((x) => x.trim()).filter(Boolean), point = reportInput.shape.observations.unwrap().element.shape.text;
  const wrong = all.map((x) => point.safeParse(x).error?.issues[0]?.message).find(Boolean);
  if (wrong) ctx.addIssue({ code: "custom", message: wrong });
  return all;
});
export const reportForm = z.object({
  dealId: id, id: id.optional(), intent: z.enum(["draft", "submit"]),
  title: reportInput.shape.title, visitedOn: reportInput.shape.visitedOn.refine((d) => d <= todayInLagos(), "The visit date can't be in the future."), summary: reportInput.shape.summary,
  readings: z.array(z.object({ metricId: id, value: blankOr(numberText("Enter a number, or leave this blank.").pipe(reportInput.shape.readings.unwrap().element.shape.value), null) })),
  milestones: z.array(z.object({ milestoneId: id, state: z.enum(["", "yes", "no"]) })),
  notes: lines, concerns: lines, files, remove: z.array(id), existing: z.number().int().min(0),
}).refine((v) => v.intent === "draft" || v.files.length + (v.id ? v.existing : 0) - v.remove.length > 0, { message: "Attach at least one piece of evidence before submitting, or save a draft.", path: ["files"] })
  .transform(({ dealId, id, intent, files, remove, readings, milestones, notes, concerns, existing: _count, ...r }) => ({
    dealId, id, intent, files, remove,
    content: {
      ...r, readings: readings.flatMap((x) => (x.value === null ? [] : [{ metricId: x.metricId, value: x.value }])),
      milestones: milestones.flatMap((m) => (m.state ? [{ milestoneId: m.milestoneId, achieved: m.state === "yes" }] : [])),
      observations: [...notes.map((text) => ({ level: "note" as const, text })), ...concerns.map((text) => ({ level: "concern" as const, text }))],
    },
  }));

/* Repayments */
const allocation = z.object({ stakeId: id, principalKobo: anyKobo, profitKobo: anyKobo });
const paid = { paidOn: z.iso.date("Enter the payment date."), reference: z.string().trim().min(3, "Enter the bank reference.").max(120, "Use 120 characters or fewer.") };
export const repaymentInput = z.object({
  ...paid, principalKobo: anyKobo, profitKobo: anyKobo,
  /** Leave out to split by each investor's share. */
  allocations: z.array(allocation).optional(),
}).refine((v) => v.principalKobo + v.profitKobo > 0, "Enter an amount above zero.");
const total = (all: { principal: number; profit: number }[], k: "principal" | "profit") => all.reduce((n, x) => n + x[k], 0);
export const repaymentForm = z.object({
  dealId: id, principal: moneyOrZero, profit: moneyOrZero, reference: paid.reference, paidOn: paid.paidOn.refine((d) => d <= todayInLagos(), "The payment date can't be in the future."),
  custom: z.boolean(), allocations: z.array(z.object({ stakeId: id, principal: moneyOrZero, profit: moneyOrZero })), files: files.min(1, "Attach proof of the payment."),
}).refine((v) => v.principal + v.profit > 0, { message: "Enter the principal, the profit, or both.", path: ["principal"] })
  .refine((v) => !v.custom || (total(v.allocations, "principal") === v.principal && total(v.allocations, "profit") === v.profit), { message: "The split must add up to the principal and profit above.", path: ["custom"] })
  .transform(({ dealId, files, principal, profit, custom, allocations, ...r }) => ({
    dealId, files, payment: { ...r, principalKobo: principal, profitKobo: profit, allocations: custom ? allocations.map((x) => ({ stakeId: x.stakeId, principalKobo: x.principal, profitKobo: x.profit })) : undefined },
  }));

/* Alerts, advice and short reasons */
export const alertInput = z.object({ dealId: id, title: sentence(120, "Enter a short title."), detail: sentence(1000, "Say what happened.") });
export const recommendationInput = z.object({
  dealId: id, alertId: id.nullish(), action: sentence(1000, "Say what should happen."), owner: z.enum(["investee", "investor", "prudent"]),
  dueOn: blankOr(date, null).nullish(),
});
export const reasons = {
  sendBack: z.string().trim().min(3, "Say what needs to change.").max(1000, "Use 1,000 characters or fewer."),
  correct: z.string().trim().min(5, "Explain why the report needs correcting.").max(500, "Use 500 characters or fewer."),
  reject: z.string().trim().min(3, "Say what is wrong.").max(500, "Use 500 characters or fewer."),
  closeAlert: sentence(500, "Say why it can be closed."),
};
export const byId = z.object({ id });
export const reasonForm = (rule: keyof typeof reasons) => z.object({ id, reason: reasons[rule] });

/** A device's address at its browser's own push service. Only those services are allowed, so the server can't be sent to any other address. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|web\.push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
export const pushInput = z.object({
  endpoint: z.url({ protocol: /^https$/, hostname: PUSH_HOSTS }).max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
