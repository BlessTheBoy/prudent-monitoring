import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, customType, date, doublePrecision, index, integer, jsonb,
  pgTable, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Uint8Array }>({
  dataType: () => "bytea",
  toDriver: (v) => v,
  fromDriver: (v) => Buffer.from(v),
});
const id = () => uuid("id").primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();
/** Money is stored in kobo, as whole numbers, so sums never drift. */
const kobo = (name: string) => bigint(name, { mode: "number" });

/** Investors and investees. Prudent staff have no organisation. */
export const organisations = pgTable("organisations", {
  id: id(),
  kind: text("kind", { enum: ["investor", "investee"] }).notNull(),
  name: text("name").notNull(),
  sector: text("sector"),
  registrationNumber: text("registration_number").unique(),
  contactEmail: text("contact_email"),
  address: text("address"),
  description: text("description"),
  createdAt: createdAt(),
});

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["agent", "manager", "investor", "investee"] }).notNull(),
  organisationId: uuid("organisation_id").references(() => organisations.id),
  active: boolean("active").notNull().default(true),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: at("locked_until"),
  createdAt: createdAt(),
}, (t) => [
  check("users_org_matches_role", sql`(${t.role} in ('agent','manager')) = (${t.organisationId} is null)`),
]);

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: at("expires_at").notNull(),
});

/** The shared facts of one investment activity. Owned by the investee, maintained by Prudent. */
export const deals = pgTable("deals", {
  id: id(),
  reference: text("reference").notNull().unique(),
  investeeId: uuid("investee_id").notNull().references(() => organisations.id),
  sector: text("sector").notNull(),
  activity: text("activity").notNull(),
  commodity: text("commodity"),
  status: text("status", { enum: ["draft", "live", "closed"] }).notNull().default("draft"),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  repaymentTerms: text("repayment_terms").notNull(),
  buyPriceKobo: kobo("buy_price_kobo"),
  sellPriceKobo: kobo("sell_price_kobo"),
  priceAlertPct: doublePrecision("price_alert_pct").notNull().default(10),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("deals_investee").on(t.investeeId)]);

/** One investor's money in a deal. This row is also what grants that investor access. */
export const stakes = pgTable("stakes", {
  id: id(),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  investorId: uuid("investor_id").notNull().references(() => organisations.id),
  amountKobo: kobo("amount_kobo").notNull(),
  agreementRef: text("agreement_ref").notNull(),
  accessEndedAt: at("access_ended_at"),
  createdAt: createdAt(),
}, (t) => [
  unique("stakes_one_per_investor").on(t.dealId, t.investorId),
  check("stakes_positive", sql`${t.amountKobo} > 0`),
]);

export const metrics = pgTable("metrics", {
  id: id(),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  name: text("name").notNull(),
  stage: text("stage", { enum: ["obtain", "hold", "sell"] }).notNull(),
  unit: text("unit").notNull(),
  expected: doublePrecision("expected").notNull(),
  dueOn: date("due_on").notNull(),
  badDirection: text("bad_direction", { enum: ["below", "above"] }).notNull().default("below"),
  limitPct: doublePrecision("limit_pct").notNull().default(10),
}, (t) => [check("metrics_valid", sql`${t.expected} > 0 and ${t.limitPct} >= 0`)]);

export const milestones = pgTable("milestones", {
  id: id(),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  title: text("title").notNull(),
  dueOn: date("due_on").notNull(),
});

/** A correction is a new row in the same series; the older version is kept as "superseded". */
export const reports = pgTable("reports", {
  id: id(),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  seriesId: uuid("series_id").notNull(),
  version: integer("version").notNull().default(1),
  status: text("status", { enum: ["draft", "submitted", "returned", "published", "superseded"] }).notNull().default("draft"),
  title: text("title").notNull(),
  visitedOn: date("visited_on").notNull(),
  summary: text("summary").notNull(),
  amendmentReason: text("amendment_reason"),
  returnNote: text("return_note"),
  preparedBy: uuid("prepared_by").notNull().references(() => users.id),
  createdAt: createdAt(),
  submittedAt: at("submitted_at"),
  verifiedBy: uuid("verified_by").references(() => users.id),
  publishedAt: at("published_at"),
}, (t) => [unique("reports_series_version").on(t.seriesId, t.version), index("reports_deal").on(t.dealId)]);

export const readings = pgTable("readings", {
  id: id(),
  reportId: uuid("report_id").notNull().references(() => reports.id, { onDelete: "cascade" }),
  metricId: uuid("metric_id").notNull().references(() => metrics.id),
  value: doublePrecision("value").notNull(),
}, (t) => [unique("readings_once").on(t.reportId, t.metricId), check("readings_positive", sql`${t.value} >= 0`)]);

export const milestoneChecks = pgTable("milestone_checks", {
  id: id(),
  reportId: uuid("report_id").notNull().references(() => reports.id, { onDelete: "cascade" }),
  milestoneId: uuid("milestone_id").notNull().references(() => milestones.id),
  achieved: boolean("achieved").notNull(),
}, (t) => [unique("milestone_checks_once").on(t.reportId, t.milestoneId)]);

export const observations = pgTable("observations", {
  id: id(),
  reportId: uuid("report_id").notNull().references(() => reports.id, { onDelete: "cascade" }),
  level: text("level", { enum: ["note", "concern"] }).notNull(),
  text: text("text").notNull(),
});

/** One transfer from the investee. It only counts once verified. */
export const repayments = pgTable("repayments", {
  id: id(),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  status: text("status", { enum: ["pending", "verified", "returned"] }).notNull().default("pending"),
  paidOn: date("paid_on").notNull(),
  reference: text("reference").notNull(),
  returnNote: text("return_note"),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  createdAt: createdAt(),
  verifiedBy: uuid("verified_by").references(() => users.id),
  verifiedAt: at("verified_at"),
}, (t) => [uniqueIndex("repayments_reference").on(t.dealId, t.reference).where(sql`${t.status} <> 'returned'`)]);

export const allocations = pgTable("allocations", {
  id: id(),
  repaymentId: uuid("repayment_id").notNull().references(() => repayments.id, { onDelete: "cascade" }),
  stakeId: uuid("stake_id").notNull().references(() => stakes.id),
  principalKobo: kobo("principal_kobo").notNull(),
  profitKobo: kobo("profit_kobo").notNull(),
}, (t) => [
  unique("allocations_once").on(t.repaymentId, t.stakeId),
  check("allocations_positive", sql`${t.principalKobo} >= 0 and ${t.profitKobo} >= 0`),
]);

export const evidence = pgTable("evidence", {
  id: id(),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  reportId: uuid("report_id").references(() => reports.id, { onDelete: "cascade" }),
  repaymentId: uuid("repayment_id").references(() => repayments.id, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  data: bytea("data").notNull(),
  uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [check("evidence_one_parent", sql`num_nonnulls(${t.reportId}, ${t.repaymentId}) = 1`)]);

export const alerts = pgTable("alerts", {
  id: id(),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  kind: text("kind", { enum: ["metric", "milestone", "price", "overdue", "manual"] }).notNull(),
  /** Identifies the condition, so re-running the checks updates an alert instead of repeating it. */
  conditionKey: text("condition_key").notNull(),
  audience: text("audience", { enum: ["everyone", "prudent"] }).notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  /** False once the condition behind the alert has cleared, so a later recurrence reopens it. */
  conditionActive: boolean("condition_active").notNull().default(true),
  createdAt: createdAt(),
  resolvedAt: at("resolved_at"),
  /** Empty when the system closed the alert itself. */
  resolvedBy: uuid("resolved_by").references(() => users.id),
  resolutionNote: text("resolution_note"),
}, (t) => [unique("alerts_condition").on(t.dealId, t.conditionKey)]);

export const recommendations = pgTable("recommendations", {
  id: id(),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  alertId: uuid("alert_id").references(() => alerts.id),
  action: text("action").notNull(),
  owner: text("owner", { enum: ["investee", "investor", "prudent"] }).notNull(),
  dueOn: date("due_on"),
  status: text("status", { enum: ["draft", "published", "done"] }).notNull().default("draft"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
  verifiedBy: uuid("verified_by").references(() => users.id),
  publishedAt: at("published_at"),
});

export const notifications = pgTable("notifications", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  dealId: uuid("deal_id").notNull().references(() => deals.id),
  title: text("title").notNull(),
  /** The deal tab to open. */
  tab: text("tab").notNull().default("overview"),
  readAt: at("read_at"),
  /** When it was handed to the person's devices, so nothing is sent twice. */
  pushedAt: at("pushed_at"),
  createdAt: createdAt(),
}, (t) => [index("notifications_user").on(t.userId, t.createdAt)]);

/** A phone or browser that shows notifications when the app is closed. Signing out deletes it. */
export const pushDevices = pgTable("push_devices", {
  endpoint: text("endpoint").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sessionHash: text("session_hash").notNull().references(() => sessions.tokenHash, { onDelete: "cascade" }),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: createdAt(),
}, (t) => [index("push_devices_user").on(t.userId)]);
/** One row: the keys that prove a push came from this app. */
export const pushKeys = pgTable("push_keys", {
  id: integer("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
}, (t) => [check("push_keys_one_row", sql`${t.id} = 1`)]);

/** Append-only. "everyone" entries appear in the deal's History tab. */
export const auditLog = pgTable("audit_log", {
  id: id(),
  /** Real time, not transaction start, so steps saved together keep their order. */
  at: at("at").notNull().default(sql`clock_timestamp()`),
  actorId: uuid("actor_id").references(() => users.id),
  actorName: text("actor_name").notNull(),
  action: text("action").notNull(),
  entityId: uuid("entity_id"),
  dealId: uuid("deal_id").references(() => deals.id),
  audience: text("audience", { enum: ["everyone", "prudent"] }).notNull(),
  summary: text("summary").notNull(),
  details: jsonb("details"),
}, (t) => [index("audit_deal").on(t.dealId, t.at)]);

export const prices = pgTable("prices", {
  id: id(),
  commodity: text("commodity").notNull(),
  source: text("source").notNull(),
  priceDate: date("price_date").notNull(),
  /** Price per metric tonne in `currency`. */
  perTonne: doublePrecision("per_tonne").notNull(),
  currency: text("currency").notNull(),
  fetchedAt: at("fetched_at").notNull().defaultNow(),
}, (t) => [unique("prices_once").on(t.commodity, t.source, t.priceDate)]);

export const fetchLog = pgTable("fetch_log", {
  source: text("source").primaryKey(),
  lastTriedAt: at("last_tried_at").notNull(),
  lastOkAt: at("last_ok_at"),
  error: text("error"),
});
