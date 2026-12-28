import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt } from "drizzle-orm";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { AppError, type Actor } from "./core";

const derive = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const SESSION_DAYS = 7, MAX_FAILURES = 10, LOCK_MINUTES = 5;
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt, 64)).toString("hex")}`;
}
async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [salt = "", hash = ""] = stored.split(":");
  const expected = Buffer.from(hash, "hex");
  const actual = await derive(password, Buffer.from(salt, "hex"), 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
const dummyHash = hashPassword(randomBytes(12).toString("hex"));

export async function signIn(db: DB, email: string, password: string, now = new Date()) {
  const [user] = await db.select().from(t.users).where(eq(t.users.email, email.trim().toLowerCase()));
  if (user?.lockedUntil && user.lockedUntil > now) throw new AppError("Too many attempts. Try again in a few minutes.", "forbidden");
  // Always do the slow check, so response time doesn't reveal which emails exist.
  const ok = await passwordMatches(password, user?.passwordHash ?? (await dummyHash));
  if (!user || !ok || !user.active) {
    if (user) {
      const failures = user.failedLogins + 1, lock = failures >= MAX_FAILURES;
      await db.update(t.users).set({ failedLogins: lock ? 0 : failures, lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null }).where(eq(t.users.id, user.id));
    }
    throw new AppError("Email or password is incorrect.", "forbidden");
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  await db.update(t.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(t.users.id, user.id));
  await db.insert(t.sessions).values({ tokenHash: hashToken(token), userId: user.id, expiresAt });
  return { token, expiresAt };
}

export async function actorFromToken(db: DB, token: string, now = new Date()): Promise<Actor | null> {
  const [row] = await db.select({ id: t.users.id, name: t.users.name, role: t.users.role, organisationId: t.users.organisationId })
    .from(t.sessions).innerJoin(t.users, eq(t.users.id, t.sessions.userId))
    .where(and(eq(t.sessions.tokenHash, hashToken(token)), gt(t.sessions.expiresAt, now), eq(t.users.active, true)));
  return row ?? null;
}
export const signOut = (db: DB, token: string) => db.delete(t.sessions).where(eq(t.sessions.tokenHash, hashToken(token)));
