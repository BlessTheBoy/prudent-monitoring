"use client";
import { useEffect, useRef, useState } from "react";
import { day } from "@/domain/format";

type Point = { date: string; perTonne: number };
const H = 200, L = 52, R = 12, T = 12, B = 26;
const usd = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });

export function PriceChart({ points, label, plan }: { points: Point[]; label: string; /** The planned selling price, in US dollars, for comparison. */ plan?: number }) {
  // Drawn at its real width, so the text stays the same size on a phone.
  const [W, setW] = useState(720), box = useRef<HTMLElement>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e!.contentRect.width))));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  const [hover, setHover] = useState<number | null>(null);
  const t0 = Date.parse(points[0]!.date), t1 = Date.parse(points.at(-1)!.date);
  const values = points.map((p) => p.perTonne), all = plan ? [...values, plan] : values, raw = Math.max(...all) - Math.min(...all) || 1;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => raw / s <= 4) ?? raw / 4;
  const lo = Math.floor(Math.min(...all) / step) * step, hi = Math.ceil(Math.max(...all) / step) * step;
  const x = (d: string) => L + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const at = hover === null ? null : points[hover]!;
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - box.left) / box.width) * W;
    setHover(points.reduce((best, p, i) => Math.abs(x(p.date) - px) < Math.abs(x(points[best]!.date) - px) ? i : best, 0));
  };
  return (
    <figure ref={box} className="mt-2">
      <figcaption className="flex justify-between gap-3 text-xs text-muted-foreground"><span>{label}, US dollars per tonne</span><span className="figure text-foreground" aria-live="polite">{at && `${day(at.date)}: ${usd(at.perTonne)}`}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} height={H} className="mt-1 w-full touch-pan-y" onPointerMove={move} onPointerLeave={() => setHover(null)} role="img" aria-label={`${label} from ${usd(values[0]!)} on ${day(points[0]!.date)} to ${usd(values.at(-1)!)} on ${day(points.at(-1)!.date)}`}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--border)" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="var(--muted-foreground)">{usd(v)}</text></g>)}
        <text x={L} y={H - 6} fontSize="12" fill="var(--muted-foreground)">{day(points[0]!.date)}</text>
        <text x={W - R} y={H - 6} textAnchor="end" fontSize="12" fill="var(--muted-foreground)">{day(points.at(-1)!.date)}</text>
        {plan && <line x1={L} x2={W - R} y1={y(plan)} y2={y(plan)} stroke="var(--foreground)" strokeDasharray="5 4" />}
        <polyline points={points.map((p) => `${x(p.date)},${y(p.perTonne)}`).join(" ")} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" />
        {at && <><line x1={x(at.date)} x2={x(at.date)} y1={T} y2={H - B} stroke="var(--muted-foreground)" /><circle cx={x(at.date)} cy={y(at.perTonne)} r="4.5" fill="var(--primary)" stroke="var(--card)" strokeWidth="2" /></>}
      </svg>
      {plan && <p className="flex items-center gap-2 text-xs"><svg width="24" height="2" aria-hidden><line x2="24" y1="1" y2="1" stroke="var(--foreground)" strokeWidth="2" strokeDasharray="5 4" /></svg>Planned selling price, <span className="figure">{usd(plan)}</span></p>}
      <details className="text-sm"><summary className="w-fit py-2 text-xs font-medium text-primary underline underline-offset-4">Show as a table</summary>
        <div className="mt-2 max-h-48 overflow-auto"><table className="w-full max-w-xs text-left text-xs"><thead><tr><th className="py-1">Date</th><th>Price per tonne</th></tr></thead>
          <tbody>{points.toReversed().map((p) => <tr key={p.date} className="border-t"><td className="py-1">{day(p.date)}</td><td>{usd(p.perTonne)}</td></tr>)}</tbody></table></div>
      </details>
    </figure>
  );
}
