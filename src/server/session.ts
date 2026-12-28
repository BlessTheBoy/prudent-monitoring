import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/db";
import { actorFromToken } from "./auth";
import { AppError } from "./core";

export const COOKIE = "prudent_session";
export const currentActor = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? actorFromToken(await getDb(), token) : null;
});
export async function requireActor() {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  return actor;
}
/** For pages: anything missing or not allowed becomes a normal "not found" page. */
export async function orNotFound<T>(work: Promise<T>): Promise<T> {
  try { return await work; } catch (e) {
    if (e instanceof AppError && e.code !== "invalid") notFound();
    throw e;
  }
}
export const isId = (s: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
