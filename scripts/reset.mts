/** Puts the demo back to its starting point. Deletes every deal, login and record, so it must be confirmed. Saved prices are kept. */
import { sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { loadSampleData } from "../src/server/sample-data";

if (!process.argv.includes("--yes")) { console.log("This deletes all deals, logins and records, then loads the samples again.\nTo go ahead: npm run db:reset -- --yes"); process.exit(1); }
const db = await getDb();
await db.execute(sql`truncate organisations, users, deals cascade`); // everything else hangs off these
await loadSampleData(db);
console.log("The demo is back to its starting point. Everyone has been signed out.");
process.exit(0);
