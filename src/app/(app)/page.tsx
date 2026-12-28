import Link from "next/link";
import { ArrowRightIcon, ChevronRightIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import { Pending } from "@/components/app-shell";
import { AdviceText, DealStatus, Empty, Facts, nextWhat, Page, Repaid, Scale, Section } from "@/components/parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { getDb } from "@/db";
import { COMMODITIES, SECTORS, type Sector } from "@/domain/catalog";
import { day, naira, nairaShort } from "@/domain/format";
import { homeName } from "@/lib/roles";
import { isStaff } from "@/server/core";
import { portfolio, workQueue, type Portfolio } from "@/server/queries";
import { requireActor } from "@/server/session";

export const generateMetadata = async () => ({ title: homeName[(await requireActor()).role] });
export default async function Home() {
  const a = await requireActor(), db = await getDb(), p = await portfolio(db, a), staff = isStaff(a), investee = a.role === "investee";
  const current = p.deals.filter((d) => d.status !== "closed"), closed = p.deals.filter((d) => d.status === "closed");
  const totals = (
    <Card>
      <CardContent className="grid items-center gap-x-10 gap-y-6 @3xl/main:grid-cols-[1fr_auto]">
        <div className="flex flex-col gap-3">
          <div><p className="text-muted-foreground">{staff ? "Outstanding across all deals" : investee ? "You still owe" : "Outstanding principal"}</p>
            <p className="figure mt-1 text-4xl font-semibold md:text-5xl" title={naira(p.totals.outstanding)}>{nairaShort(p.totals.outstanding)}</p></div>
          <Repaid {...p.totals} />
        </div>
        <Facts className="figure grid-cols-3 gap-6 @3xl/main:gap-10 [&_dd]:text-lg [&_dd]:font-semibold" rows={[[investee ? "Received" : "Deployed", nairaShort(p.totals.deployed)], ["Principal repaid", nairaShort(p.totals.repaid)], ["Profit paid", nairaShort(p.totals.profit)]]} />
      </CardContent>
    </Card>
  );
  return (
    <Page title={homeName[a.role]} actions={staff && <Button asChild><Link href="/deals/new"><PlusIcon data-icon="inline-start" />New deal</Link></Button>}>
      {staff ? <><Work queue={await workQueue(db, a)} manager={a.role === "manager"} />{totals}</> : totals}
      <Section title={`${staff ? "Deals at risk" : investee ? "Needs your attention" : "Needs attention"}${p.alerts.length ? ` (${p.alerts.length})` : ""}`}>
        {/* One card per deal, however many alerts it has. */}
        {p.alerts.length ? [...new Set(p.alerts.map((x) => x.dealId))].map((id) => p.alerts.filter((x) => x.dealId === id)).map((all) => (
          <Alert key={all[0]!.dealId} role={undefined} variant="destructive"><TriangleAlertIcon />
            <AlertTitle className="flex flex-col gap-1 text-base font-semibold">{all.map((x) => <h3 key={x.id}>{x.title}</h3>)}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
              <span className="figure text-muted-foreground">{all[0]!.investee} · {nairaShort(all[0]!.outstanding)} {investee ? "still owed" : "outstanding"}</span>
              {all.map((x) => x.recommendation && <div key={x.id} className="w-full rounded-lg border bg-card p-3"><AdviceText brief r={x.recommendation} role={a.role} /></div>)}
              <Button asChild variant="outline" className="no-underline!"><Link href={`/deals/${all[0]!.dealId}`}>View deal<ArrowRightIcon data-icon="inline-end" /></Link></Button>
            </AlertDescription>
          </Alert>)) : <Empty>No open alerts on {investee ? "your" : "these"} deals.</Empty>}
      </Section>
      <Section title={staff ? "All deals" : "Your deals"}>
        {current.length ? <Deals rows={current} investee={investee} /> : <Empty>{staff ? "No current deals. Create one once you have the signed agreement." : "No current deals. Prudent adds them once the investment agreement is signed."}</Empty>}
      </Section>
      {closed.length > 0 && <Section title="Closed deals"><Deals rows={closed} investee={investee} /></Section>}
    </Page>
  );
}

const Deals = ({ rows, investee }: { rows: Portfolio["deals"]; investee: boolean }) => <ul className="grid gap-4 @2xl/main:grid-cols-2">{rows.map((d) => (
  <li key={d.id}><Link href={`/deals/${d.id}`} className="block h-full rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring"><Card className="relative h-full transition-shadow hover:shadow-md hover:ring-primary/40">
    <CardHeader><CardTitle><h3>{d.investee}</h3></CardTitle><CardDescription>{d.commodity ? COMMODITIES[d.commodity]?.label : SECTORS[d.sector as Sector].label} · {d.reference}</CardDescription><CardAction><DealStatus status={d.status} openAlerts={d.openAlerts} /></CardAction></CardHeader>
    <CardContent className="flex-1">
      <p className="figure mb-4 text-2xl font-semibold">{nairaShort(d.money.outstanding)} <span className="text-sm font-normal text-muted-foreground">{d.status === "closed" ? "owed, fully repaid" : `${investee ? "still owed" : "outstanding"} of ${nairaShort(d.money.deployed)}`}</span></p>
      {d.progress && d.status !== "closed" && <Scale m={d.progress} />}
    </CardContent>
    <CardFooter>
      <Facts className="w-full grid-cols-2 [&_dd]:font-medium" rows={[["Next", d.next && <>{nextWhat(d.next)}<span className="block text-xs font-normal text-muted-foreground">by {day(d.next.dueOn)}</span></>], ["Last site visit", d.lastVisitOn ? day(d.lastVisitOn) : "None yet"]]} />
    </CardFooter>
    <Pending />
  </Card></Link></li>))}</ul>;

type Queue = Awaited<ReturnType<typeof workQueue>>;
function Work({ queue, manager }: { queue: Queue; manager: boolean }) {
  type Item = { key: string; href: string; what: string; where: string; by: string; tag: React.ReactNode; mine: boolean };
  const waiting = (what: string) => <Badge variant="secondary">{manager ? what : "With a manager"}</Badge>;
  // One visit can settle every overdue check on a deal, so they are one job.
  const visits = [...new Set(queue.overdue.map((o) => o.dealId))].map((id) => queue.overdue.filter((o) => o.dealId === id));
  const items: Item[] = [
    ...queue.drafts.map((d) => ({ key: d.dealId, href: `/deals/${d.dealId}`, what: `New deal with ${d.investee}`, where: d.reference, by: `Set up by ${d.by}`, mine: manager, tag: waiting("Deal to make live") })),
    ...queue.reports.map((r) => ({ key: r.id, href: r.status === "submitted" ? `/deals/${r.dealId}?tab=reports` : `/deals/${r.dealId}/report?id=${r.id}`, what: r.title, where: r.investee, by: `Prepared by ${r.by}`, mine: r.status === "submitted" ? manager : r.own,
      tag: r.status === "submitted" ? waiting("Report to verify") : r.status === "returned" ? <Badge variant="destructive">Report sent back</Badge> : <Badge variant="warning">Draft report</Badge> })),
    ...queue.repayments.map((r) => ({ key: r.id, href: `/deals/${r.dealId}?tab=money`, what: `${naira(r.amount)} payment`, where: r.investee, by: `Recorded by ${r.by}`, mine: manager, tag: waiting("Payment to verify") })),
    ...queue.recommendations.map((r) => ({ key: r.id, href: `/deals/${r.dealId}`, what: r.title, where: r.investee, by: `Drafted by ${r.by}`, mine: manager, tag: waiting("Recommendation to publish") })),
    ...visits.map((all) => ({ key: all[0]!.id, href: `/deals/${all[0]!.dealId}/report`, what: `Visit ${all[0]!.investee} and report`, where: all[0]!.reference, by: `${all.length} overdue ${all.length === 1 ? "check" : "checks"}`, mine: !manager, tag: <Badge variant="warning">Visit needed</Badge> })),
  ];
  const mine = items.filter((i) => i.mine), others = items.filter((i) => !i.mine);
  const list = (rows: Item[]) => <Card className="py-0"><ul className="divide-y">{rows.map((i) => (
    <li key={i.key}><Link href={i.href} className="relative flex flex-wrap items-center justify-between gap-2 px-(--card-spacing) py-3 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted"><span className="min-w-0"><span className="block font-medium">{i.what}</span><span className="text-muted-foreground">{i.where} · {i.by}</span></span><span className="flex items-center gap-2">{i.tag}<ChevronRightIcon className="size-4 text-muted-foreground" /></span><Pending /></Link></li>))}</ul></Card>;
  return <>
    <Section title={mine.length ? `For you to do (${mine.length})` : "For you to do"}>{mine.length ? list(mine) : <Empty>You&apos;re up to date. {manager ? "Anything that needs your check appears here." : "Reports sent back and overdue visits appear here."}</Empty>}</Section>
    {others.length > 0 && <Section title={`Waiting on others (${others.length})`}>{list(others)}</Section>}
  </>;
}
