import { handleSchedule } from "@vercel/schedules";
import { getDb } from "@/db";
import { refreshPrices } from "@/server/prices";

export const maxDuration = 60; // the slowest price source alone can take about 30 seconds

/** Runs every morning (see vercel.json): updates prices, then checks every live deal for targets that have come due. On Vercel only the scheduler can reach it. */
export const POST = handleSchedule(async () => {
  console.log("Daily refresh:", JSON.stringify(await refreshPrices(await getDb())));
});
