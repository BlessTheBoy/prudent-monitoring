export const naira = (kobo: number) =>
  "₦" + (kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });

/** ₦130m style, for headlines. */
export function nairaShort(kobo: number): string {
  const n = kobo / 100, abs = Math.abs(n);
  const [d, s] = abs >= 1e9 ? [1e9, "bn"] : abs >= 1e6 ? [1e6, "m"] : abs >= 1e3 ? [1e3, "k"] : [1, ""];
  return "₦" + (n / (d as number)).toLocaleString("en-NG", { maximumFractionDigits: 2 }) + s;
}
export const quantity = (value: number, unit: string) =>
  unit === "naira" ? naira(value * 100) : `${value.toLocaleString("en-NG", { maximumFractionDigits: 2 })} ${unit}`;
/** The number without its unit, for "80 of 100 tonnes". */
export const amount = (value: number, unit: string) => unit === "naira" ? naira(value * 100) : value.toLocaleString("en-NG", { maximumFractionDigits: 2 });

export const clip = (s: string, max = 90) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

export const day = (iso: string) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const moment = (d: Date) =>
  d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
