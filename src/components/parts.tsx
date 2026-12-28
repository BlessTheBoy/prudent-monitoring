import { ActivityIcon, BanknoteIcon, Building2Icon, ChevronRightIcon, CircleCheckIcon, CircleDotIcon, ClipboardListIcon, FileTextIcon, LightbulbIcon, PencilIcon, TriangleAlertIcon, Undo2Icon, UsersIcon, type LucideIcon } from "lucide-react";
import { TopBar, type Crumb } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Empty as EmptyBox, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import type { MetricState } from "@/domain/calc";
import type { Role } from "@/server/core";
import { amount, day, quantity } from "@/domain/format";
import { cn } from "@/lib/utils";

type PageProps = { title: string; crumbs?: Crumb[]; description?: React.ReactNode; badge?: React.ReactNode; actions?: React.ReactNode; narrow?: boolean; children: React.ReactNode };
export function Page({ title, crumbs = [], description, badge, actions, narrow, children }: PageProps) {
  return (
    <>
      <TopBar crumbs={crumbs} here={title} />
      <main id="main" tabIndex={-1} className={cn("@container/main mx-auto flex w-full flex-1 flex-col gap-8 px-4 py-6 outline-none md:px-8 md:py-8", narrow ? "max-w-4xl" : "max-w-6xl")}>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-3 gap-y-2"><h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>{badge}</div>{description && <p className="mt-1.5 max-w-prose text-muted-foreground">{description}</p>}</div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
        {children}
      </main>
      <footer className="border-t px-4 py-5 text-xs text-muted-foreground md:px-8">© 2026 Faruq Bakare. All rights reserved. Built for a technical assessment with fictional businesses and people.</footer>
    </>
  );
}
export function Section({ title, action, className, children }: { title: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return <section className={cn("flex flex-col gap-3", className)}><div className="flex min-h-9 flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{title}</h2>{action}</div>{children}</section>;
}
export const Empty = ({ children }: { children: React.ReactNode }) => <EmptyBox className="border"><EmptyHeader><EmptyDescription>{children}</EmptyDescription></EmptyHeader></EmptyBox>;

export function DealStatus({ status, openAlerts }: { status: string; openAlerts: number }) {
  if (status === "draft") return <Badge variant="warning">Being set up</Badge>;
  if (status === "closed") return <Badge variant="outline">Closed</Badge>;
  return openAlerts ? <Badge variant="destructive"><TriangleAlertIcon />At risk: {openAlerts} open {openAlerts === 1 ? "alert" : "alerts"}</Badge> : <Badge variant="outline">No open alerts</Badge>;
}

type Measure = { name: string; unit: string; expected: number; dueOn: string; badDirection: "below" | "above"; value: number | null; state: MetricState; deviationPct: number; verifiedOn?: string | null };
/** Says what a reading means, so a half-full bar isn't mistaken for a problem. */
function meaning(m: Measure, ended?: boolean) {
  if (m.state === "deviation") return `${m.deviationPct}% ${m.badDirection} target`;
  if (ended && m.state !== "on_target") return "Deal closed before this was checked";
  if (m.state === "overdue") return "Prudent has not verified it yet";
  if (m.state === "on_target") return m.deviationPct === 0 ? "Target met" : "Within the agreed limit";
  return m.value === null ? "Not checked yet" : "Not due yet";
}
/** "80 of 100 tonnes", with the part that matters standing out. */
export const Reading = ({ value, was, m, className }: { value: number; was?: number; m: { expected: number; unit: string }; className?: string }) =>
  <span className={cn("figure text-muted-foreground", className)}><b className="font-semibold text-foreground">{was !== undefined && was !== value && `${amount(was, m.unit)} → `}{amount(value, m.unit)}</b> of {quantity(m.expected, m.unit)}</span>;
/** The weighbridge scale: verified amount against target, with the ruler running to 100%. */
export function Scale({ m, ended }: { m: Measure; /** The deal has closed, so nothing more will be checked. */ ended?: boolean }) {
  const bad = m.state === "deviation", pct = m.value === null ? 0 : Math.min(100, (m.value / m.expected) * 100);
  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-medium">{m.name}</span>
        {m.value === null ? <span className="figure text-muted-foreground">Target {quantity(m.expected, m.unit)}</span> : <Reading value={m.value} m={m} />}
      </div>
      <div className="scale-marks relative mt-1.5 h-3 overflow-hidden rounded-sm border bg-card" role="img" aria-label={m.value === null ? "Not yet verified" : `${Math.round(pct)}% of target`}><div className={cn("h-full", bad ? "bg-destructive" : "bg-primary")} style={{ width: `${pct}%` }} /></div>
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs text-muted-foreground"><span className={bad ? "font-semibold text-destructive" : ""}>{meaning(m, ended)}</span><span>{m.state === "deviation" || m.state === "overdue" ? "Was due" : "Due"} {day(m.dueOn)}{m.verifiedOn && ` · Checked ${day(m.verifiedOn)}`}</span></p>
    </div>
  );
}
type Next = { what: string; amount: { value: number; unit: string } | null; dueOn: string };
export const nextWhat = (n: Next) => `${n.what}${n.amount ? `, ${quantity(n.amount.value, n.amount.unit)}` : ""}`;

type AdviceRow = { action: string; owner: "investee" | "investor" | "prudent"; dueOn: string | null; status: "draft" | "published" | "done" };
const ownerName = { investee: "the investee", investor: "the investor", prudent: "Prudent" };
/** A recommendation, worded for the person reading it: what to do, who has to do it, by when. */
export function AdviceText({ r, role, brief }: { r: AdviceRow; role: Role; /** Two lines at most, where the full text is one tap away. */ brief?: boolean }) {
  const you = r.owner === role || (r.owner === "prudent" && (role === "agent" || role === "manager")), open = r.status === "published";
  return (
    <div className="flex w-full flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="text-muted-foreground">{you && role === "investee" && open ? "What you need to do" : "Prudent recommends"}</span>{r.status === "draft" ? <Badge variant="warning">Draft</Badge> : r.status === "done" ? <Badge variant="success">Done</Badge> : <Badge variant="secondary">In progress</Badge>}</div>
      <div className={cn("font-medium", brief && "line-clamp-2")}>{r.action}</div>
      <div className="text-xs text-muted-foreground">{you ? "For you" : `For ${ownerName[r.owner]}`}{r.dueOn && ` · Due ${day(r.dueOn)}`}</div>
    </div>
  );
}

/** Detail most people don't need at a glance, one tap away. */
export function More({ label, open, children }: { label: string; open?: boolean; children: React.ReactNode }) {
  return <details open={open}><summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md py-1.5 text-sm font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"><ChevronRightIcon className="size-4 transition-transform [details[open]>summary>&]:rotate-90" />{label}</summary><div className="mt-2">{children}</div></details>;
}

/** Read from the start of an entry, so what someone typed after it can't change the icon. */
const LOOKS: [RegExp, LucideIcon, string?][] = [
  [/alert (closed|cleared)|deal closed/i, CircleCheckIcon, "text-success"], [/alert/i, TriangleAlertIcon, "text-destructive"], [/overdue/i, ClipboardListIcon, "text-warning"],
  [/sent back|rejected/i, Undo2Icon, "text-destructive"], [/monitoring/i, ActivityIcon], [/access|login|added to/i, UsersIcon], [/recommend/i, LightbulbIcon],
  [/payment/i, BanknoteIcon], [/report|verify|draft|correction/i, FileTextIcon], [/terms/i, PencilIcon], [/^(created|updated) inv/i, Building2Icon]];
/** One thing that happened: an icon and a few words to scan, then the detail, then who and when. */
export function LogLine({ text, about, meta, badge, unread }: { text: string; /** Goes before the detail, such as the deal's name. */ about?: string; meta: React.ReactNode; badge?: React.ReactNode; unread?: boolean }) {
  const [, head = text, all] = /^([^:.]+)(?:: |\. )(.+)$/s.exec(text) ?? [], [, Icon, color] = LOOKS.find(([is]) => is.test(head)) ?? [null, CircleDotIcon];
  const rest = all?.replace(/^₦0 principal, |, ₦0 profit$/, ""); // a zero adds nothing to read
  return (
    <span className="flex w-full items-start gap-3">
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-full bg-muted [&_svg]:size-4", color ?? "text-muted-foreground")}><Icon aria-hidden /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-0.5 sm:flex-row sm:justify-between">
        <span className="min-w-0"><span className={cn("block", unread ? "font-semibold" : "font-medium")}>{head} {badge}</span>{(about || rest) && <span className={cn("block text-muted-foreground", about && "line-clamp-2")}>{[about, rest].filter(Boolean).join(" · ")}</span>}</span>
        <span className="shrink-0 text-xs text-muted-foreground sm:pt-0.5 sm:text-right">{meta}</span>
      </span>
    </span>
  );
}
/** How much of the principal has come back. */
export function Repaid({ repaid, deployed }: { repaid: number; deployed: number }) {
  if (!deployed) return null;
  const pct = Math.floor((repaid / deployed) * 100); // never says 100% while anything is owed
  return <div className="flex max-w-md items-center gap-3"><Progress value={pct} aria-label={`${pct}% of principal repaid`} className="h-2 *:data-[slot=progress-indicator]:bg-success" /><span className="figure shrink-0 text-sm text-muted-foreground">{pct}% repaid</span></div>;
}
export const Facts = ({ rows, className }: { rows: (readonly [string, React.ReactNode])[]; className?: string }) => <dl className={cn("grid gap-4 text-sm", className)}>{rows.map(([k, v]) => v && <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="mt-0.5">{v}</dd></div>)}</dl>;
