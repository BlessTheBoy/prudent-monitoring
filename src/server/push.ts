import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { generateVAPIDKeys, sendNotification } from "web-push";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { pushInput } from "@/domain/schemas";
import { hashToken } from "./auth";
import type { Actor } from "./core";

const HOUR = 3_600_000;
/** Push services ask who is sending. A web address will do, so nobody's email is needed. */
const sender = () => `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "prudent-monitoring-faruq.vercel.app"}`;

/** The pair of keys that proves pushes come from this app. Made once, on first use, and kept in the database. */
async function keys(db: DB) {
  const read = async () => (await db.select().from(t.pushKeys))[0];
  const saved = await read();
  if (saved) return saved;
  await db.insert(t.pushKeys).values({ id: 1, ...generateVAPIDKeys() }).onConflictDoNothing();
  return (await read())!;
}
export const pushPublicKey = async (db: DB) => (await keys(db)).publicKey;

/** One device, tied to the sign-in that turned it on, so signing out stops its notifications. */
export async function savePushDevice(db: DB, a: Actor, token: string, input: unknown) {
  const { endpoint, keys: k } = pushInput.parse(input), row = { userId: a.id, sessionHash: hashToken(token), p256dh: k.p256dh, auth: k.auth };
  await db.insert(t.pushDevices).values({ endpoint, ...row }).onConflictDoUpdate({ target: t.pushDevices.endpoint, set: row });
}
export const removePushDevice = (db: DB, a: Actor, endpoint: string) => db.delete(t.pushDevices).where(and(eq(t.pushDevices.endpoint, endpoint), eq(t.pushDevices.userId, a.id)));

type Device = typeof t.pushDevices.$inferSelect;
export type Send = (device: Device, payload: string) => Promise<unknown>;

/**
 * Sends anything new to people's devices. Runs after the work is saved, so a slow or broken push service never holds it up.
 * The text says only that something is new: a locked phone may be read by anyone.
 */
export async function sendPushes(db: DB, send?: Send, now = new Date()) {
  // Claimed in one step, so two requests finishing together never send the same news twice.
  const news = await db.update(t.notifications).set({ pushedAt: now }).where(and(isNull(t.notifications.pushedAt), isNull(t.notifications.readAt), gt(t.notifications.createdAt, new Date(now.getTime() - HOUR)))).returning({ userId: t.notifications.userId });
  if (!news.length) return 0;
  const devices = await db.select({ device: t.pushDevices }).from(t.pushDevices).innerJoin(t.users, eq(t.users.id, t.pushDevices.userId))
    .where(and(eq(t.users.active, true), inArray(t.pushDevices.userId, [...new Set(news.map((n) => n.userId))])));
  if (!devices.length) return 0;
  const { publicKey, privateKey } = await keys(db);
  const deliver: Send = send ?? ((d, payload) => sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { vapidDetails: { subject: sender(), publicKey, privateKey }, TTL: 86_400, timeout: 10_000 }));
  const sent = await Promise.all(devices.map(async ({ device }) => {
    const n = news.filter((x) => x.userId === device.userId).length;
    try { await deliver(device, JSON.stringify({ title: "Prudent Monitoring", body: n === 1 ? "You have a new update." : `You have ${n} new updates.`, url: "/alerts" })); return 1; }
    catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.delete(t.pushDevices).where(eq(t.pushDevices.endpoint, device.endpoint)); // the person removed it on their side
      else console.error("Push failed", status ?? (e instanceof Error ? e.message : e));
      return 0;
    }
  }));
  return sent.reduce((a: number, b) => a + b, 0);
}
