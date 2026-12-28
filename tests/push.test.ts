import { beforeAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openLocal, type DB } from "@/db";
import * as t from "@/db/schema";
import { actorFromToken, signIn, signOut } from "@/server/auth";
import type { Actor } from "@/server/core";
import { pushPublicKey, removePushDevice, savePushDevice, sendPushes, type Send } from "@/server/push";
import { raiseAlert } from "@/server/risk";
import { DEMO_LOGINS, DEMO_PASSWORD, loadSampleData } from "@/server/sample-data";

const device = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: "key", auth: "auth" } });
let db: DB, s: Awaited<ReturnType<typeof loadSampleData>>;
beforeAll(async () => { db = await openLocal(); s = await loadSampleData(db, "2026-12-27"); });
async function login(email: string) { const { token } = await signIn(db, email, DEMO_PASSWORD); return { token, a: (await actorFromToken(db, token)) as Actor }; }
const collect = () => { const sent: { to: string; payload: string }[] = []; const send: Send = async (d, payload) => { sent.push({ to: d.endpoint.split("/").pop()!, payload }); }; return { sent, send }; };
const news = () => raiseAlert(db, s.manager, { dealId: s.deals.alpha, title: "Buyer has gone quiet", detail: "No reply since 10 December." });

it("tells each affected person's device once, without names or amounts", async () => {
  await db.update(t.notifications).set({ pushedAt: new Date() }); // the samples are not news
  const investorA = await login(DEMO_LOGINS.investorA), investorB = await login(DEMO_LOGINS.investorB);
  await savePushDevice(db, investorA.a, investorA.token, device("a"));
  await savePushDevice(db, investorB.a, investorB.token, device("b"));
  await news();
  const { sent, send } = collect();
  expect(await sendPushes(db, send)).toBe(1); // B is not on this deal
  expect(sent[0]!.to).toBe("a");
  expect(JSON.parse(sent[0]!.payload)).toEqual({ title: "Prudent Monitoring", body: "You have a new update.", url: "/alerts" });
  expect(await sendPushes(db, send)).toBe(0);

  await signOut(db, investorA.token);
  await news();
  expect(await sendPushes(db, send)).toBe(0); // signed out, so this device stays quiet
});
it("moves a shared device to whoever signed in last, and forgets one its owner removed", async () => {
  const investee = await login(DEMO_LOGINS.alpha), manager = await login(DEMO_LOGINS.manager);
  await savePushDevice(db, manager.a, manager.token, device("shared"));
  await savePushDevice(db, investee.a, investee.token, device("shared"));
  await removePushDevice(db, manager.a, device("shared").endpoint); // no longer the manager's to remove
  await news();
  await sendPushes(db, async () => { throw Object.assign(new Error("Gone"), { statusCode: 410 }); });
  expect(await db.select().from(t.pushDevices).where(eq(t.pushDevices.endpoint, device("shared").endpoint))).toEqual([]);
});
it("only accepts real push services, and keeps one set of keys", async () => {
  const { a, token } = await login(DEMO_LOGINS.manager);
  for (const endpoint of ["https://evil.example/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://127.0.0.1/x"]) await expect(savePushDevice(db, a, token, { ...device("x"), endpoint })).rejects.toThrow();
  expect(await pushPublicKey(db)).toBe(await pushPublicKey(db));
});
