import { eq, sql } from "drizzle-orm";
import { strFromU8, unzipSync } from "fflate";
import type { DB } from "@/db";
import * as t from "@/db/schema";
import { FX } from "./facts";
import { runAllChecks } from "./risk";

type Point = { commodity: string; source: string; priceDate: string; perTonne: number; currency: string };
export type Get = (url: string, timeoutMs?: number) => Promise<Response>;
const BUSHELS_PER_TONNE = 36.7437; // soybeans, 60 lb bushel
const isoDay = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);
const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

export const defaultGet: Get = async (url, timeoutMs = 15_000) => {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
};

/** Reads Yahoo's chart format. `expectCurrency` stops a silent unit change from producing wrong prices. */
export function parseYahoo(json: any, commodity: string, source: string, expectCurrency: string, toUsdPerTonne: number): Point[] {
  const r = json?.chart?.result?.[0];
  if (r?.meta?.currency !== expectCurrency) throw new Error(`Unexpected currency ${r?.meta?.currency}`);
  const byDay = new Map<string, number>();
  const closes: unknown[] = r.indicators?.quote?.[0]?.close ?? [];
  (r.timestamp ?? []).forEach((ts: number, i: number) => { if (valid(closes[i])) byDay.set(isoDay(ts), closes[i]); });
  if (valid(r.meta.regularMarketPrice) && valid(r.meta.regularMarketTime)) byDay.set(isoDay(r.meta.regularMarketTime), r.meta.regularMarketPrice);
  if (!byDay.size) throw new Error("No prices returned");
  return [...byDay].map(([priceDate, p]) => ({ commodity, source, priceDate, perTonne: p * toUsdPerTonne, currency: "USD" }));
}

/** UN Comtrade gives total value and weight, so value divided by tonnes is the average price. */
export function parseComtrade(json: any, year: number): Point[] {
  const row = (json?.data ?? []).find((d: any) => d.motCode === 0 && d.partnerCode === 0) ?? json?.data?.[0];
  const kg = [row?.netWgt, row?.altQty, row?.qty].find(valid);
  if (!kg || !valid(row?.primaryValue)) return [];
  return [{ commodity: "sesame", source: "comtrade_sesame", priceDate: `${year}-12-31`, perTonne: (row.primaryValue / kg) * 1000, currency: "USD" }];
}

/** Finds the "Soybeans ($/mt)" column in the World Bank monthly workbook. */
export function parseWorldBank(xlsx: Uint8Array): Point[] {
  const files = unzipSync(xlsx, { filter: (f) => f.name === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name) });
  const shared = [...strFromU8(files["xl/sharedStrings.xml"]!).matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => [...m[1]!.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join("").trim());
  for (const [name, data] of Object.entries(files)) {
    if (!name.includes("worksheets")) continue;
    const rows = [...strFromU8(data).matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
      const cells: Record<string, string> = {};
      for (const c of r[1]!.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>[\s\S]*?<v>([^<]*)<\/v>/g)) cells[c[1]!] = /t="s"/.test(c[2]!) ? shared[Number(c[3])] ?? "" : c[3]!;
      return cells;
    });
    const at = rows.findIndex((r) => Object.values(r).includes("Soybeans"));
    const col = at < 0 ? undefined : Object.keys(rows[at]!).find((k) => rows[at]![k] === "Soybeans");
    if (!col || rows[at + 1]?.[col] !== "($/mt)") continue;
    return rows.flatMap((r) => {
      const m = /^(\d{4})M(\d{2})$/.exec(r.A ?? ""), price = Number(r[col]);
      if (!m || !valid(price)) return [];
      const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).toISOString().slice(0, 10);
      return [{ commodity: "soybeans", source: "worldbank_soy", priceDate: end, perTonne: price, currency: "USD" }];
    }).slice(-36);
  }
  throw new Error("Soybeans column not found");
}

const yahoo = (symbol: string, range: string) => `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?range=${range}&interval=1d`;
/** Yahoo's names for the next few monthly lithium contracts, nearest first. */
export const lithiumContracts = (now = new Date()) => [0, 1, 2, 3].map((n) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n, 1)); return `LTH${"FGHJKMNQUVXZ"[d.getUTCMonth()]}${String(d.getUTCFullYear()).slice(2)}.CMX`; });
const SOURCES: Record<string, (get: Get) => Promise<Point[]>> = {
  exchange_rate: async (get) => {
    const j: any = await (await get("https://open.er-api.com/v6/latest/USD")).json();
    if (!valid(j?.rates?.NGN)) throw new Error("No naira rate returned");
    return [{ commodity: FX, source: "exchange_rate", priceDate: isoDay(j.time_last_update_unix), perTonne: j.rates.NGN, currency: "NGN" }];
  },
  yahoo_soy: async (get) => parseYahoo(await (await get(yahoo("ZS=F", "1y"))).json(), "soybeans", "yahoo_soy", "USX", BUSHELS_PER_TONNE / 100),
  yahoo_lithium: async (get) => {
    // The combined feed is empty at times because this market trades thinly, so fall back to the nearest contract with a price.
    let problem: unknown;
    for (const symbol of ["LTH=F", ...lithiumContracts()]) {
      try { return parseYahoo(await (await get(yahoo(symbol, "3mo"))).json(), "lithium", "yahoo_lithium", "USD", 1000); } catch (e) { problem ??= e; }
    }
    throw problem;
  },
  worldbank_soy: async (get) => {
    const page = await (await get("https://www.worldbank.org/en/research/commodity-markets")).text();
    const link = /https:\/\/thedocs\.worldbank\.org\/[^"]*CMO-Historical-Data-Monthly\.xlsx/.exec(page)?.[0];
    if (!link) throw new Error("Workbook link not found");
    return parseWorldBank(new Uint8Array(await (await get(link, 45_000)).arrayBuffer()));
  },
  comtrade_sesame: async (get) => {
    const out: Point[] = [], last = new Date().getUTCFullYear() - 1;
    for (const year of [last, last - 1, last - 2]) {
      const url = `https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=566&period=${year}&cmdCode=120740&flowCode=X&partnerCode=0`;
      try { out.push(...parseComtrade(await (await get(url)).json(), year)); } catch (e) { if (!out.length && year === last - 2) throw e; }
      if (get === defaultGet) await new Promise((r) => setTimeout(r, 2500)); // the free endpoint is rate limited
    }
    if (!out.length) throw new Error("No sesame data returned");
    return out;
  },
};

/** Fetches every source separately, so one failing never blocks the rest. Saved prices are kept on failure. */
export async function refreshPrices(db: DB, get: Get = defaultGet) {
  const results = await Promise.all(Object.entries(SOURCES).map(async ([source, load]) => {
    try { return { source, points: await load(get), error: null }; }
    catch (e) { return { source, points: [] as Point[], error: (e instanceof Error ? e.message : String(e)).slice(0, 200) }; }
  }));
  const now = new Date();
  // Counts as the automatic refresh too, so the next page visit doesn't repeat it.
  await db.insert(t.fetchLog).values({ source: "refresh", lastTriedAt: now }).onConflictDoUpdate({ target: t.fetchLog.source, set: { lastTriedAt: now } });
  for (const r of results) {
    if (r.points.length) await db.insert(t.prices).values(r.points.map((p) => ({ ...p, fetchedAt: now })))
      .onConflictDoUpdate({ target: [t.prices.commodity, t.prices.source, t.prices.priceDate], set: { perTonne: sql`excluded.per_tonne`, fetchedAt: now } });
    await db.insert(t.fetchLog).values({ source: r.source, lastTriedAt: now, lastOkAt: r.error ? null : now, error: r.error })
      .onConflictDoUpdate({ target: t.fetchLog.source, set: { lastTriedAt: now, error: r.error, ...(r.error ? {} : { lastOkAt: now }) } });
  }
  await runAllChecks(db);
  return results.map(({ source, points, error }) => ({ source, saved: points.length, error }));
}

/** At most one automatic refresh every six hours, claimed atomically so parallel visits don't repeat it. */
export async function refreshIfDue(db: DB, get: Get = defaultGet) {
  const now = new Date();
  const claimed = await db.insert(t.fetchLog).values({ source: "refresh", lastTriedAt: now })
    .onConflictDoUpdate({ target: t.fetchLog.source, set: { lastTriedAt: now }, setWhere: sql`${t.fetchLog.lastTriedAt} < now() - interval '6 hours'` }).returning();
  if (claimed.length) { await refreshPrices(db, get); await db.update(t.fetchLog).set({ lastOkAt: new Date() }).where(eq(t.fetchLog.source, "refresh")); }
}
