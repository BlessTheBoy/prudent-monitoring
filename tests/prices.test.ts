import { expect, it } from "vitest";
import { openLocal } from "@/db";
import * as t from "@/db/schema";
import { marketPrice } from "@/server/facts";
import { parseComtrade, parseYahoo, refreshPrices } from "@/server/prices";

const chart = (currency: string, price: number, time: number) => ({ chart: { result: [{ meta: { currency, regularMarketPrice: price, regularMarketTime: time }, timestamp: [time - 86400], indicators: { quote: [{ close: [null] }] } }] } });

it("converts soybean cents per bushel to dollars per tonne", () => {
  const [p] = parseYahoo(chart("USX", 1276.5, 1798135499), "soybeans", "yahoo_soy", "USX", 36.7437 / 100);
  expect(p).toMatchObject({ priceDate: "2026-12-24", currency: "USD" });
  expect(p!.perTonne).toBeCloseTo(469.03, 1);
  expect(() => parseYahoo(chart("USD", 12.7, 1798135499), "soybeans", "yahoo_soy", "USX", 1)).toThrow("Unexpected currency");
});
it("works out the average sesame export price from value and weight", () => {
  const row = { motCode: 0, partnerCode: 0, netWgt: null, altQty: 362874451, primaryValue: 414254534.973 };
  expect(parseComtrade({ data: [row] }, 2024)[0]!.perTonne).toBeCloseTo(1141.6, 1);
  expect(parseComtrade({ data: [] }, 2026)).toEqual([]);
});
it("keeps the last saved price when every source fails, and records why", async () => {
  const db = await openLocal();
  await db.insert(t.prices).values({ commodity: "soybeans", source: "yahoo_soy", priceDate: "2026-12-01", perTonne: 460, currency: "USD" });
  const results = await refreshPrices(db, async () => { throw new Error("HTTP 503"); });
  expect(results.every((r) => r.error === "HTTP 503")).toBe(true);
  expect(await marketPrice(db, "soybeans", "2026-12-27")).toMatchObject({ perTonne: 460, outdated: true, nairaPerTonneKobo: null });
  expect(await marketPrice(db, "lithium", "2026-12-27")).toBeNull();
});
