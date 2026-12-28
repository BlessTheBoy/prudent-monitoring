import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheckIcon, CircleDashedIcon, CircleXIcon, ClipboardListIcon, FileTextIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import * as act from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Pending } from "@/components/app-shell";
import { AddInvestorDialog, AdviceDialog, RaiseAlertDialog, ReasonDialog } from "@/components/forms/short-forms";
import { AdviceText, DealStatus, Empty, Facts, LogLine, More, nextWhat, Page, Reading, Repaid, Scale, Section } from "@/components/parts";
import { PriceChart } from "@/components/price-chart";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/db";
import { assessMetric, daysBetween } from "@/domain/calc";
import { COMMODITIES, SECTORS, type Sector } from "@/domain/catalog";
import { day, moment, naira, nairaShort, quantity } from "@/domain/format";
import { homeName } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { dealName, dealView, organisations, type DealView } from "@/server/queries";
import { isId, orNotFound, requireActor } from "@/server/session";

const TABS = { overview: "Overview", reports: "Reports", money: "Money", history: "History" } as const;
type Tab = keyof typeof TABS;
type P = { v: DealView; staff: boolean; manager: boolean };
type Look = Record<string, readonly [React.ComponentProps<typeof Badge>["variant"], string]>;
const ends = (n: number) => n < 0 ? `${-n} ${n === -1 ? "day" : "days"} ago` : n === 0 ? "Today" : `In ${n} ${n === 1 ? "day" : "days"}`;
const investorList = (v: DealView) => new Intl.ListFormat("en-GB").format(v.access.filter((s) => !s.endedAt).map((s) => s.investor)) || "its investors";
const Rows = ({ children }: { children: React.ReactNode }) => <Card className="py-0"><ul className="divide-y">{children}</ul></Card>;
const row = "px-(--card-spacing) py-3";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> };
export async function generateMetadata({ params }: Props) {
  const a = await requireActor(), { id } = await params;
  return { title: (isId(id) && await dealName(await getDb(), a, id)) || "Deal" };
}
export default async function DealPage({ params, searchParams }: Props) {
  const a = await requireActor(), { id } = await params, asked = (await searchParams).tab ?? "";
  if (!isId(id)) notFound();
  const db = await getDb(), v = await orNotFound(dealView(db, a, id)), d = v.deal;
  const tab: Tab = asked in TABS ? (asked as Tab) : "overview";
  const staff = v.role === "agent" || v.role === "manager", manager = v.role === "manager", investee = v.role === "investee", p = { v, staff, manager };
  const lastVisit = v.reports.filter((r) => r.status === "published").map((r) => r.visitedOn).sort().at(-1);
  const waiting = { overview: 0, history: 0, reports: v.reports.filter((r) => r.status === "submitted").length, money: v.repayments.filter((r) => r.status === "pending").length };
  const closedOn = v.history.find((h) => h.summary.startsWith("Deal closed"))?.at;
  const investors = manager && d.status !== "closed" ? await organisations(db, a, "investor") : [];
  return (
    <Page title={v.investee.name} crumbs={[{ href: "/", label: homeName[v.role] }]} description={`${d.commodity ? COMMODITIES[d.commodity]?.label : SECTORS[d.sector as Sector].label} · ${d.reference}`}
      badge={<DealStatus status={d.status} openAlerts={v.alerts.filter((x) => x.status === "open" && x.audience === "everyone").length} />}
      actions={staff && d.status === "live" && <><Button asChild variant="outline"><Link href={`/deals/${id}/repayment`}>Record payment</Link></Button><Button asChild><Link href={`/deals/${id}/report`}><PlusIcon data-icon="inline-start" />New report</Link></Button></>}>
      {staff && d.status === "draft" && <Alert role={undefined} variant="warning"><AlertTitle>Not live yet. Only Prudent can see this deal</AlertTitle><AlertDescription className="flex flex-col items-start gap-3">{!manager ? "A manager checks it and makes it live." : <ActionButton action={act.goLive.bind(null, { id })} done="The deal is live" confirm={{ title: "Go live with this deal?", body: `${v.investee.name} and ${investorList(v)} will get access and be notified. A live deal can't go back to being set up, so check the terms and targets first.`, button: "Go live" }}>Go live</ActionButton>}</AlertDescription></Alert>}
      {staff && d.status === "live" && v.total.outstanding === 0 && <Alert role={undefined} variant="info"><CircleCheckIcon /><AlertTitle>All principal has been repaid</AlertTitle><AlertDescription className="flex flex-col items-start gap-3">
        {!waiting.reports && !waiting.money ? manager ? "You can close this deal now." : "A manager can close this deal now." : "First, a manager needs to settle the report or payment still waiting."}
        {manager && !waiting.reports && !waiting.money && <ActionButton action={act.closeDeal.bind(null, { id })} done="Deal closed" confirm={{ title: "Close this deal?", body: "The records stay, but monitoring and alerts stop for good. Everyone on the deal will be notified.", button: "Close deal" }}>Close deal</ActionButton>}
      </AlertDescription></Alert>}
      {d.status === "closed" && <Alert role={undefined} variant="info"><CircleCheckIcon /><AlertTitle>{closedOn ? `Closed on ${moment(closedOn).split(",")[0]}, fully repaid` : "Closed, fully repaid"}</AlertTitle><AlertDescription>Monitoring has stopped. The records stay here.</AlertDescription></Alert>}
      <Card className={tab !== "overview" ? "max-md:pb-(--card-spacing)!" : ""}>
        <CardContent className="grid items-center gap-x-10 gap-y-6 @4xl/main:grid-cols-[1fr_auto]">
          <div className="flex flex-col gap-3">
            <div><p className="text-muted-foreground">{investee ? "Still owed" : "Outstanding principal"}</p><p className="figure mt-1 text-4xl font-semibold" title={naira(v.money.outstanding)}>{nairaShort(v.money.outstanding)}</p></div>
            <Repaid {...v.money} />
          </div>
          {/* On a phone the other tabs keep only the headline, so their own content starts higher up. */}
          <Facts className={cn("figure grid-cols-2 gap-x-8 @xl/main:grid-cols-4 @4xl/main:gap-x-10 [&_dd]:font-semibold", tab !== "overview" && "max-md:hidden")} rows={[[investee ? "Received" : "Deployed", nairaShort(v.money.deployed)], ["Principal repaid", nairaShort(v.money.repaid)], ["Last verified visit", lastVisit ? day(lastVisit) : "None yet"],
            ["Deal ends", <>{day(d.endsOn)}{d.status === "live" && <span className="block font-normal text-muted-foreground">{ends(daysBetween(v.today, d.endsOn))}</span>}</>]]} />
        </CardContent>
        {(v.next || (v.role === "investor" && v.total.pooled)) && <CardFooter className={cn("flex-wrap justify-between gap-x-8 gap-y-1", tab !== "overview" && "max-md:hidden")}>
          {v.next && <p><span className="text-muted-foreground">Next</span> <b className="mx-1.5 font-semibold">{nextWhat(v.next)}</b> <span className="text-muted-foreground">by {day(v.next.dueOn)}</span></p>}
          {v.role === "investor" && v.total.pooled && <p className="figure"><span className="text-muted-foreground">Your share</span> <b className="mx-1.5 font-semibold">{Number(v.total.sharePct.toFixed(1))}% of {nairaShort(v.total.deployed)}</b> <span className="text-muted-foreground">Whole deal owes {nairaShort(v.total.outstanding)}</span></p>}</CardFooter>}
      </Card>
      <div className="flex flex-col gap-6">
        {/* Links, not tab buttons: each tab has its own address, so notifications can open the right one. */}
        <nav aria-label="Deal sections" className="grid grid-cols-4 rounded-lg bg-muted p-1 sm:w-fit sm:min-w-md">
          {(Object.keys(TABS) as Tab[]).map((k) => <Link key={k} href={k === "overview" ? `/deals/${id}` : `/deals/${id}?tab=${k}`} scroll={false} aria-current={tab === k ? "page" : undefined} className={cn("relative inline-flex h-10 items-center justify-center gap-1.5 overflow-hidden rounded-md px-2 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-8", tab === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>{TABS[k]}{staff && waiting[k] > 0 && <Badge className="figure h-4 px-1.5">{waiting[k]}<span className="sr-only"> waiting for verification</span></Badge>}<Pending /></Link>)}
        </nav>
        {tab === "overview" ? <Overview {...p} investors={investors} /> : tab === "reports" ? <Reports {...p} /> : tab === "money" ? <MoneyTab {...p} /> : <History v={v} staff={staff} />}
      </div>
    </Page>
  );
}

function Overview({ v, staff, manager, investors }: P & { investors: { id: string; name: string }[] }) {
  const d = v.deal, live = d.status === "live", open = v.alerts.filter((x) => x.status === "open"), closed = v.alerts.filter((x) => x.status === "resolved");
  const risks = open.filter((x) => x.audience === "everyone"), overdue = open.filter((x) => x.audience === "prudent");
  const general = v.recommendations.filter((r) => !r.alertId || !open.some((x) => x.id === r.alertId));
  const ended = d.status === "closed", lastVisit = v.reports.filter((r) => r.status === "published").map((r) => r.visitedOn).sort().at(-1);
  const mark = { achieved: [CircleCheckIcon, "text-success", () => "Reached"], missed: [CircleXIcon, "text-destructive", (due: string) => `Missed, was due ${due}`], upcoming: [CircleDashedIcon, "text-muted-foreground", (due: string) => ended ? "Not checked" : `Due ${due}`], unchecked: [ClipboardListIcon, "text-warning", (due: string) => `Was due ${due}, not checked yet`] } as const;
  const closeAlert = (x: (typeof open)[number]) => manager && <ReasonDialog rule="closeAlert" id={x.id} trigger="Close alert" title="Close this alert?" description={x.title} label="Why is it safe to close?" button="Close alert" />;
  return (
    // On a phone this reads top to bottom: problems, progress, terms, then the market. On a wide screen the terms sit beside the rest.
    <div className="grid items-start gap-8 @4xl/main:grid-cols-[minmax(0,1fr)_20rem] @4xl/main:grid-rows-[auto_1fr]">
      <div className="flex min-w-0 flex-col gap-8">
        {(risks.length > 0 || (staff && live)) && <Section title={risks.length ? `Open alerts (${risks.length})` : "Alerts"} action={staff && live && <div className="flex flex-wrap gap-2"><AdviceDialog dealId={d.id} />{manager && <RaiseAlertDialog dealId={d.id} />}</div>}>
          {risks.map((x) => (
            <Alert key={x.id} role={undefined} variant="destructive"><TriangleAlertIcon />
              <AlertTitle className="text-base font-semibold"><h3>{x.title}</h3></AlertTitle>
              <AlertDescription className="flex flex-col gap-4">{x.facts ? <Facts className="figure mt-2 grid-cols-2 @xl/main:grid-cols-4 [&_dd]:font-semibold" rows={x.facts} /> : <span>{x.detail}</span>}
                <Advice rows={v.recommendations.filter((r) => r.alertId === x.id)} v={v} manager={manager} />
                {staff && <div className="flex flex-wrap gap-2"><AdviceDialog dealId={d.id} alertId={x.id} />{closeAlert(x)}</div>}
              </AlertDescription>
            </Alert>))}
          {!risks.length && <p className="text-sm text-muted-foreground">No open alerts.</p>}
          {overdue.length > 0 && <Alert role={undefined} variant="warning"><ClipboardListIcon />
            <AlertTitle><h3>{overdue.length === 1 ? "1 check is" : `${overdue.length} checks are`} overdue <Badge variant="outline" className="ml-1">Internal</Badge></h3></AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
              <ul className="w-full divide-y divide-warning/20">{overdue.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{x.title.replace("Verification overdue: ", "")}</span>{closeAlert(x)}</li>)}</ul>
              <Button asChild variant="outline" className="no-underline!"><Link href={`/deals/${d.id}/report`}>Report a visit</Link></Button>
            </AlertDescription>
          </Alert>}
        </Section>}
        {general.length > 0 && <Section title={risks.length ? "Other recommendations" : "Recommendations"}><Advice rows={general} v={v} manager={manager} /></Section>}
        <Section title="Progress"><Card><CardContent className="flex flex-col gap-6">{v.metrics.map((m) => <Scale key={m.id} m={{ ...m, verifiedOn: m.verifiedOn === lastVisit ? null : m.verifiedOn }} ended={ended} />)}</CardContent></Card></Section>
      </div>
      <div className="flex min-w-0 flex-col gap-8 @4xl/main:row-span-2">
        {v.milestones.length > 0 && <Section title="Milestones"><Rows>{v.milestones.map((m) => { const [Icon, color, says] = mark[m.state]; return <li key={m.id} className={cn(row, "flex items-start gap-3")}><Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", color)} /><span><span className="font-medium">{m.title}</span><span className={cn("block text-xs", m.state === "missed" ? color : "text-muted-foreground")}>{says(day(m.dueOn))}</span></span></li>; })}</Rows></Section>}
        <Section title="Terms" action={(manager ? d.status !== "closed" : staff && d.status === "draft") && <Button asChild variant="outline" size="sm"><Link href={`/deals/${d.id}/edit`}>Edit terms</Link></Button>}>
          <Card><CardContent className="flex flex-col gap-3">
            <Facts className="[&_dd]:font-medium" rows={[["Repayment", d.repaymentTerms], ["Period", `${day(d.startsOn)} to ${day(d.endsOn)}`], ["Agreement", v.agreementRef]]} />
            <More label="About this deal"><Facts rows={[["Activity", d.activity], ["Business", v.investee.description], ["Location", v.investee.address]]} /></More>
          </CardContent></Card>
        </Section>
        {v.role !== "investor" && <Section title="Who can see this deal">
          <Rows>{v.access.map((s) => <li key={s.stakeId} className={cn(row, "flex flex-col items-start gap-1")}>
            <span className="flex w-full flex-wrap justify-between gap-x-3"><span className="font-medium">{s.investor}</span><span className="figure">{nairaShort(s.outstanding)} <span className="text-muted-foreground">still owed</span></span></span>
            <span className="text-xs text-muted-foreground">{s.endedAt ? `Access ended ${moment(s.endedAt)}` : `Agreement ${s.agreementRef}${s.outstanding ? "" : " · Repaid, so access can end"}`}</span>
            {manager && !s.endedAt && s.outstanding === 0 && <ActionButton variant="outline" size="sm" action={act.endAccess.bind(null, { id: s.stakeId })} done="Access ended" confirm={{ title: `End ${s.investor}'s access?`, body: "Their principal has been repaid. They will no longer see this deal or its records, and this can't be undone here.", button: "End access" }}>End access</ActionButton>}
          </li>)}</Rows>
          {v.role === "investee" && <p className="text-sm text-muted-foreground">You own these records. Your agreements require sharing them until the principal is repaid.</p>}
          {manager && d.status !== "closed" && <div><AddInvestorDialog dealId={d.id} live={live} investors={investors.filter((o) => !v.access.some((s) => s.investor === o.name)).map((o) => ({ value: o.id, label: o.name }))} /></div>}
        </Section>}
      </div>
      <div className="flex min-w-0 flex-col gap-8">
        {d.commodity && d.status !== "closed" && <Market v={v} staff={staff} />}
        {closed.length > 0 && <More label={`${closed.length} closed ${closed.length === 1 ? "alert" : "alerts"}`}><Rows>{closed.map((x) => <li key={x.id} className={cn(row, "flex items-start gap-3")}><CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" /><span><span className="font-medium">{x.title}</span><span className="block text-muted-foreground">{x.resolutionNote}</span><span className="block text-xs text-muted-foreground">{x.closedBy ? `Closed by ${x.closedBy}` : "Closed automatically"}{x.resolvedAt && ` · ${moment(x.resolvedAt)}`}</span></span></li>)}</Rows></More>}
      </div>
    </div>
  );
}

function Advice({ rows, v, manager }: { rows: DealView["recommendations"]; v: DealView; manager: boolean }) {
  if (!rows.length) return null;
  return <ul className="flex flex-col gap-3">{rows.map((r) => (
    <li key={r.id} className="flex flex-col items-start gap-3 rounded-lg border bg-card p-3 text-sm">
      <AdviceText r={r} role={v.role} />
      {manager && r.status === "draft" && <ActionButton size="sm" action={act.publishRecommendation.bind(null, { id: r.id })} done="Recommendation published" confirm={{ title: "Publish this recommendation?", body: `${v.investee.name} and ${investorList(v)} will see it and be notified.`, button: "Publish" }}>Publish recommendation</ActionButton>}
      {manager && r.status === "published" && <ActionButton size="sm" variant="outline" action={act.completeRecommendation.bind(null, { id: r.id })} done="Marked as done">Mark as done</ActionButton>}
    </li>))}</ul>;
}

function Market({ v, staff }: { v: DealView; staff: boolean }) {
  const p = v.market, d = v.deal, c = COMMODITIES[d.commodity!]!, comparable = c.comparable !== false, yearly = !!p?.source.measures.startsWith("Yearly");
  const now = p?.nairaPerTonneKobo ? naira(Math.round(p.nairaPerTonneKobo / 1e5) * 1e5) : null;
  const gap = comparable && p?.nairaPerTonneKobo && d.sellPriceKobo ? (p.nairaPerTonneKobo / d.sellPriceKobo - 1) * 100 : null;
  const from = p && `${p.source.measures} · ${yearly ? p.priceDate.slice(0, 4) : day(p.priceDate)}`, usd = p && `${p.currency} ${p.perTonne.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  const off = gap === null ? 0 : (d.sellPriceKobo! / p!.nairaPerTonneKobo! - 1) * 100;
  const plan: [string, string | false][] = [["Planned buy", !!d.buyPriceKobo && naira(d.buyPriceKobo)], ["Planned sell", !!d.sellPriceKobo && naira(d.sellPriceKobo)], ["Planned margin", !!v.margin && `${v.margin.marginPct}%`], ["Sell vs market", gap !== null && `${Math.abs(off).toFixed(1)}% ${off > 0 ? "above" : "below"}`]];
  return (
    <Section title={`${c.label} market price`}>
      {!p ? <Empty>No market price is available right now. Everything else on this deal is unaffected.</Empty> : <Card>
        <CardHeader>
          <CardTitle className="figure text-2xl">{now ?? usd} <span className="text-base font-normal text-muted-foreground">a tonne</span></CardTitle>
          <CardDescription>{from}{!now && ". No exchange rate saved, so there is no naira value"}</CardDescription>
          {p.outdated && <CardAction><Badge variant="warning">Outdated</Badge></CardAction>}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {plan.some(([, x]) => x) && <Facts className="figure grid-cols-2 rounded-lg bg-muted/50 px-4 py-3 @xl/main:grid-cols-4 [&_dd]:font-semibold" rows={plan} />}
          {p.outdated && <p className="text-warning">Too old to rely on, so it won&apos;t raise alerts.</p>}
          {!comparable && <p className="text-muted-foreground">{c.caution}</p>}
          {v.priceHistory.length > 5 && <PriceChart points={v.priceHistory} label={p.source.name} plan={comparable && d.sellPriceKobo && p.fxRate ? d.sellPriceKobo / 100 / p.fxRate : undefined} />}
          <More label="About this price"><ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
            {comparable && c.caution && <li>{c.caution}</li>}
            {now && <li className="figure">About {usd}{p.fxRate && `, at ₦${p.fxRate.toLocaleString("en-NG", { maximumFractionDigits: 0 })} to $1 on ${day(p.fxDate!)}`}</li>}
            {v.margin && <li>The planned margin is before other costs</li>}
            {staff && !p.outdated && !p.source.canAlert && <li>This price never raises an alert</li>}
            {yearly && v.priceHistory.length <= 5 && <li>There is no chart, because only yearly figures are published</li>}
            <li>Source: {p.source.name}, last fetched {moment(p.fetchedAt)}</li>
          </ul></More>
        </CardContent>
      </Card>}
    </Section>
  );
}

function Files({ rows }: { rows: DealView["reports"][number]["evidence"] }) {
  if (!rows.length) return null;
  return <ul className="flex flex-wrap gap-2">{rows.map((f) => <li key={f.id} className="max-w-full"><Button asChild variant="outline" className="max-w-full"><a href={`/files/${f.id}`} target="_blank" rel="noreferrer"><FileTextIcon data-icon="inline-start" /><span className="truncate">{f.filename}</span></a></Button></li>)}</ul>;
}

function Reports({ v, staff, manager }: P) {
  const look = { draft: ["warning", "Draft"], submitted: ["secondary", "Waiting for verification"], returned: ["destructive", "Sent back"], published: ["success", "Verified"], superseded: ["outline", "Replaced by a newer version"] } satisfies Look;
  const closed = v.deal.status === "closed", older = v.reports.filter((r) => r.status === "superseded");
  const card = (r: (typeof v.reports)[number], folded = false) => {
    const current = !closed && r.status === "published" && !v.reports.some((x) => x.seriesId === r.seriesId && x.version > r.version), mine = !closed && (r.status === "draft" || r.status === "returned");
    const before = v.reports.find((x) => x.seriesId === r.seriesId && x.version === r.version - 1), checking = staff && r.status === "submitted";
    const concerns = r.observations.filter((o) => o.level === "concern"), notes = r.observations.filter((o) => o.level !== "concern");
        return <Card key={r.id} className={folded ? "bg-muted/30" : ""}>
          <CardHeader><CardTitle><h3>{r.title}{r.version > 1 && <span className="font-normal text-muted-foreground"> · Version {r.version}</span>}</h3></CardTitle><CardDescription>Visited {day(r.visitedOn)}</CardDescription><CardAction><Badge variant={look[r.status][0]}>{look[r.status][1]}</Badge></CardAction></CardHeader>
          <CardContent className="flex flex-col gap-4">
            {r.returnNote && r.status === "returned" && <Alert role={undefined} variant="destructive"><AlertTitle>Sent back</AlertTitle><AlertDescription>{r.returnNote}</AlertDescription></Alert>}
            {r.amendmentReason && <p><span className="text-muted-foreground">Corrected because</span> {r.amendmentReason}</p>}
            {r.readings.length > 0 && <dl className="grid gap-3 @2xl/main:grid-cols-2">{r.readings.map((x) => {
              const m = v.metrics.find((y) => y.id === x.metricId)!, was = before?.readings.find((y) => y.metricId === x.metricId)?.value;
              const newest = !m.verifiedOn || m.verifiedOn <= r.visitedOn, after = assessMetric(m, x.value, v.today), bad = after.state === "deviation";
              return <div key={x.metricId} className="rounded-lg bg-muted/50 px-4 py-3"><dt className="text-muted-foreground">{m.name}</dt><dd>
                <Reading value={x.value} was={was} m={m} className="[&_b]:text-xl" />
                <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-border"><span className={cn("block h-full rounded-full", bad ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.min(100, (x.value / m.expected) * 100)}%` }} /></span>
                {checking && <span className="mt-2 block text-xs text-muted-foreground">Due {day(m.dueOn)} · {m.value === null ? "Not verified before" : `Last verified ${quantity(m.value, m.unit)}`}</span>}
                {checking && newest && bad && m.state !== "deviation" && <span className="mt-1 block font-medium text-destructive">Publishing raises an alert: {after.deviationPct}% {m.badDirection} target</span>}
                {checking && newest && !bad && v.alerts.some((y) => y.status === "open" && y.kind === "metric" && y.title.startsWith(`${m.name} is `)) && <span className="mt-1 block font-medium text-success">Publishing closes the open alert</span>}</dd></div>;
            })}</dl>}
            {(concerns.length > 0 || r.milestones.length > 0) && <ul className="flex flex-col gap-2">
              {concerns.map((o, i) => <li key={i} className="flex items-start gap-2 font-medium"><TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" /><span><span className="sr-only">Concern: </span>{o.text}</span></li>)}
              {r.milestones.map((x) => <li key={x.milestoneId} className="flex items-start gap-2">{x.achieved ? <CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleXIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />}<span>{v.milestones.find((y) => y.id === x.milestoneId)!.title}{x.achieved ? <span className="sr-only">: reached</span> : ": not reached"}</span></li>)}
            </ul>}
            <Files rows={r.evidence} />
            {/* Whoever is checking the report has to read the notes, so they start open. */}
            <More label="Inspection notes" open={staff && (checking || mine)}><div className="flex max-w-prose flex-col gap-2 text-muted-foreground"><p className="whitespace-pre-line">{r.summary}</p>{notes.map((o, i) => <p key={i}>{o.text}</p>)}</div></More>
          </CardContent>
          <CardFooter className="flex-wrap justify-between gap-3">
            <p className="text-xs text-muted-foreground">{r.selfVerified ? `Prepared and verified by ${r.preparedBy}` : `Prepared by ${r.preparedBy}${r.verifiedBy ? `, verified by ${r.verifiedBy}` : ""}`}{r.publishedAt && ` · ${moment(r.publishedAt).split(",")[0]}`}{staff && !manager && r.status === "submitted" && ". A manager needs to verify it."}</p>
            {staff && <div className="flex flex-wrap gap-2">
              {mine && <><Button asChild variant="outline"><Link href={`/deals/${v.deal.id}/report?id=${r.id}`}>Edit</Link></Button><ActionButton action={act.submitReport.bind(null, { id: r.id })} done={manager ? "Ready for you to verify" : "Sent to a manager"}>{manager ? "Ready to verify" : "Submit for verification"}</ActionButton></>}
              {r.status === "submitted" && manager && <><ReasonDialog rule="sendBack" id={r.id} trigger="Send back" title="Send this report back?" description={`${r.preparedBy} can fix it and submit it again.`} label="What needs to change?" button="Send back" />
                <ActionButton action={act.publishReport.bind(null, { id: r.id })} done="Report published" confirm={{ title: "Publish this report?", body: `${v.investee.name} and ${investorList(v)} will see it and be notified. Published reports can't be deleted, only corrected with a new version.`, button: "Verify and publish" }}>Verify and publish</ActionButton></>}
              {current && <ReasonDialog rule="correct" dealId={v.deal.id} id={r.id} trigger="Correct this report" title="Correct this report" description={`This starts version ${r.version + 1}. The current version stays in place until the new one is verified.`} label="Why does it need correcting?" button="Start correction" />}
            </div>}
          </CardFooter>
        </Card>;
  };
  return (
    <Section title="Monitoring reports">
      {!v.reports.length ? <Empty>{staff ? "No reports yet. Add one after your first visit." : "No reports yet. They appear here once Prudent has verified them."}</Empty> : v.reports.filter((r) => r.status !== "superseded").map((r) => {
        const earlier = older.filter((x) => x.seriesId === r.seriesId && (r.status === "published"));
        return <div key={r.id} className="flex flex-col gap-2">{card(r)}
          {earlier.length > 0 && <More label={`Show ${earlier.length === 1 ? "the earlier version" : `${earlier.length} earlier versions`}`}><div className="flex flex-col gap-3">{earlier.map((x) => card(x, true))}</div></More>}
        </div>; })}
    </Section>
  );
}

function MoneyTab({ v, staff, manager }: P) {
  const look = { pending: ["secondary", "Waiting for verification"], verified: ["success", "Verified"], returned: ["destructive", "Rejected"] } satisfies Look;
  const mine = v.role === "investor" && v.total.pooled, investee = v.role === "investee";
  const sums = (x: { deployed: number; repaid: number; outstanding: number; profit: number }) => [["Put in", x.deployed], ["Principal repaid", x.repaid], ["Still owed", x.outstanding], ["Profit paid", x.profit]] as const;
  const owed = v.access.length > 1 ? [...v.access, { ...v.total, stakeId: "total", investor: "Total" }] : v.access;
  return (
    <div className="flex flex-col gap-8">
      <Section title={v.role === "investor" ? "Your money" : investee ? "What you owe" : "Who is owed what"}>
        {v.role === "investor" ? <Card><CardContent className="flex flex-col gap-4">
          <Facts className="figure grid-cols-2 @2xl/main:grid-cols-4 [&_dd]:text-base [&_dd]:font-semibold" rows={sums(v.money).map(([k, n]) => [k, naira(n)])} />
          
        </CardContent></Card> : <Card className="py-0">
          <ul className="divide-y sm:hidden">{owed.map((s) => <li key={s.stakeId} className={row}><p className="mb-2 font-medium">{s.investor}</p><Facts className="figure grid-cols-2 gap-2" rows={sums(s).map(([k, n]) => [k, naira(n)])} /></li>)}</ul>
          <Table className="max-sm:hidden"><TableHeader><TableRow><TableHead className="pl-(--card-spacing)">Investor</TableHead>{sums(v.total).map(([k], i) => <TableHead key={k} className={cn("text-right", i === 3 && "pr-(--card-spacing)")}>{k}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{owed.map((s) => <TableRow key={s.stakeId} className={s.stakeId === "total" ? "bg-muted/50 font-semibold" : ""}><TableCell className="pl-(--card-spacing) font-medium">{s.investor}</TableCell>{sums(s).map(([k, n], i) => <TableCell key={k} className={cn("figure text-right", i === 3 && "pr-(--card-spacing)")}>{naira(n)}</TableCell>)}</TableRow>)}</TableBody></Table>
        </Card>}
      </Section>
      <Section title="Payments">
        {!v.repayments.length ? <Empty>No payments yet. Terms: {v.deal.repaymentTerms}</Empty> : v.repayments.map((r) => (
          <Card key={r.id}>
            <CardHeader><CardTitle><h3 className="figure text-lg">{naira(r.principal + r.profit)}</h3></CardTitle><CardDescription>Paid {day(r.paidOn)}{r.reference && ` · ${r.reference}`}</CardDescription><CardAction><Badge variant={look[r.status][0]}>{look[r.status][1]}</Badge></CardAction></CardHeader>
            <CardContent className="flex flex-col gap-3">
              {r.status === "pending" && r.principal > v.total.outstanding && <Alert role={undefined} variant="warning"><AlertTitle>This is more than is still owed</AlertTitle><AlertDescription>{naira(r.principal)} of principal against {naira(v.total.outstanding)} owed. {manager ? "Reject it, then record the right amount." : "A manager needs to reject it."}</AlertDescription></Alert>}
              {r.returnNote && <Alert role={undefined} variant="destructive"><AlertTitle>Rejected</AlertTitle><AlertDescription>{r.returnNote}</AlertDescription></Alert>}
              <p className="figure text-muted-foreground">{r.profit === 0 ? "All principal" : r.principal === 0 ? "All profit" : `${naira(r.principal)} principal · ${naira(r.profit)} profit`}{mine && ` · Your share of ${naira(r.total.principal + r.total.profit)}`}</p>
              {r.split.length > 1 && <ul className="figure rounded-lg bg-muted/50 px-4 py-2">{r.split.map((s) => <li key={s.investor} className="flex flex-wrap justify-between gap-x-3 py-1.5"><span className="text-muted-foreground">{s.investor}</span><span>{naira(s.principal + s.profit)}{r.profit > 0 && r.principal > 0 && <span className="text-muted-foreground">, incl. {naira(s.profit)} profit</span>}</span></li>)}</ul>}
              <Files rows={r.evidence} />
            </CardContent>
            <CardFooter className="flex-wrap justify-between gap-3">
              <p className="text-xs text-muted-foreground">{r.selfVerified ? `Recorded and verified by ${r.recordedBy}` : `Recorded by ${r.recordedBy}${r.verifiedBy ? `, verified by ${r.verifiedBy}` : ""}`}{r.status === "pending" && staff && !manager && ". Counts once a manager verifies it."}</p>
              {r.status === "pending" && manager && <div className="flex flex-wrap gap-2"><ReasonDialog rule="reject" id={r.id} trigger="Reject" title="Reject this payment?" description="It stays in the records as rejected and changes nothing that is owed." label="What is wrong with it?" button="Reject payment" />
                {r.principal <= v.total.outstanding && <ActionButton action={act.verifyRepayment.bind(null, { id: r.id })} done="Payment verified" confirm={{ title: `Verify ${naira(r.principal + r.profit)}?`, body: `Check the amount against the proof first. ${r.principal ? `Outstanding principal will fall from ${naira(v.total.outstanding)} to ${naira(v.total.outstanding - r.principal)}` : "Outstanding principal won't change"}, and everyone on this deal will be notified.`, button: "Verify payment" }}>Verify payment</ActionButton>}</div>}
            </CardFooter>
          </Card>))}
      </Section>
    </div>
  );
}

const History = ({ v, staff }: { v: DealView; staff: boolean }) => <Section title="History"><Rows>{v.history.map((h) => <li key={h.id} className={row}><LogLine text={h.summary} badge={staff && h.internal && <Badge variant="outline" className="ml-1">Internal</Badge>} meta={<>{h.actor}<span className="sm:hidden"> · </span><span className="whitespace-nowrap sm:block">{moment(h.at)}</span></>} /></li>)}</Rows></Section>;
