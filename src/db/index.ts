import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
const migrationsFolder = path.join(process.cwd(), "drizzle");

/** Embedded Postgres. With no directory it lives in memory, which is what the tests use. */
export async function openLocal(dir?: string): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  if (dir) mkdirSync(dir, { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as DB;
}

export async function openHosted(url: string): Promise<DB> {
  const { default: postgres } = await import("postgres");
  const { drizzle } = await import("drizzle-orm/postgres-js");
  return drizzle(postgres(url, { max: 5, prepare: false, onnotice: () => {} }), { schema }) as unknown as DB;
}

const holder = globalThis as unknown as { prudentDb?: Promise<DB> };

/** Opened on first use and kept across hot reloads: the embedded database allows only one connection. */
export function getDb(): Promise<DB> {
  return (holder.prudentDb ??= (async () => {
    if (process.env.DATABASE_URL) return openHosted(process.env.DATABASE_URL);
    if (process.env.VERCEL) throw new Error("DATABASE_URL must be set on hosted deployments");
    return openLocal(path.join(process.cwd(), ".data", "db"));
  })().catch((e) => { holder.prudentDb = undefined; throw e; }));
}
