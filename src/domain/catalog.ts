/** Sector starter lists and commodities. Adding a sector or commodity is a change here, not to the database. */

export type MetricTemplate = { name: string; stage: "obtain" | "hold" | "sell"; unit: string; badDirection: "below" | "above" };
const m = (name: string, stage: MetricTemplate["stage"], unit: string, badDirection: "below" | "above" = "below"): MetricTemplate =>
  ({ name, stage, unit, badDirection });

export const SECTORS = {
  agriculture: { label: "Agriculture", metrics: [m("Harvested", "obtain", "tonnes"), m("In storage", "hold", "tonnes"), m("Sold", "sell", "tonnes")] },
  commodity_trading: { label: "Commodity trading", metrics: [m("Bought", "obtain", "tonnes"), m("In warehouse", "hold", "tonnes"), m("Sold", "sell", "tonnes")] },
  mining: { label: "Mining", metrics: [m("Mined", "obtain", "tonnes"), m("Stockpiled", "hold", "tonnes"), m("Sold", "sell", "tonnes")] },
  general_commerce: { label: "General commerce", metrics: [m("Stock bought", "obtain", "naira"), m("Stock in shop", "hold", "naira"), m("Sales", "sell", "naira")] },
} as const;
export type Sector = keyof typeof SECTORS;

export type SourceId = "yahoo_soy" | "worldbank_soy" | "comtrade_sesame" | "yahoo_lithium";
export type PriceSource = {
  id: SourceId; name: string; measures: string;
  /** Older than this many days is shown as outdated. */
  freshDays: number;
  /** Only live market prices may raise alerts. */
  canAlert: boolean;
};

export const COMMODITIES: Record<string, { label: string; caution?: string; /** False when the price is for a different product, so it must not be compared with the plan. */ comparable?: boolean; sources: PriceSource[] }> = {
  soybeans: { label: "Soybeans", sources: [
    { id: "yahoo_soy", name: "Chicago futures via Yahoo Finance", measures: "Latest futures price", freshDays: 5, canAlert: true },
    { id: "worldbank_soy", name: "World Bank commodity prices", measures: "Monthly average", freshDays: 62, canAlert: false },
  ] },
  sesame: { label: "Sesame", caution: "A yearly average from trade records, not today's price.", sources: [
    { id: "comtrade_sesame", name: "UN Comtrade, Nigerian exports", measures: "Yearly average export value", freshDays: 730, canAlert: false },
  ] },
  lithium: { label: "Lithium", comparable: false, caution: "For refined lithium, not mined ore. A market signal only.", sources: [
    { id: "yahoo_lithium", name: "Lithium hydroxide futures via Yahoo Finance", measures: "Latest futures price", freshDays: 5, canAlert: false },
  ] },
};
/** Whether a price alert can ever be raised for this commodity. */
export const canPriceAlert = (commodity: string | null | undefined) => !!commodity && !!COMMODITIES[commodity]?.sources.some((s) => s.canAlert);
