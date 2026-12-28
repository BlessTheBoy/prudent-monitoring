import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) { console.log("No DATABASE_URL set. The embedded database updates itself on start."); process.exit(0); }
const client = postgres(url, { max: 1 });
await migrate(drizzle(client), { migrationsFolder: path.join(process.cwd(), "drizzle") });
await client.end();
console.log("Database is up to date.");
