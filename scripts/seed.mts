import { getDb } from "../src/db";
import { refreshPrices } from "../src/server/prices";
import { loadSampleData } from "../src/server/sample-data";

const db = await getDb();
await loadSampleData(db);
console.log("Sample data loaded. Fetching live prices...");
console.table(await refreshPrices(db));
process.exit(0);
