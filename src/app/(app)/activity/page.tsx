import Link from "next/link";
import { updatePrices } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Empty, LogLine, Page, Section } from "@/components/parts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getDb } from "@/db";
import { day, moment } from "@/domain/format";
import { activity, sourceHealth } from "@/server/queries";
import { orNotFound, requireActor } from "@/server/session";

export const metadata = { title: "Activity" };
const sourceName: Record<string, string> = { exchange_rate: "Naira exchange rate", yahoo_soy: "Soybean futures (Yahoo Finance)", worldbank_soy: "Soybeans (World Bank)", comtrade_sesame: "Sesame exports (UN Comtrade)", yahoo_lithium: "Lithium futures (Yahoo Finance)" };
export default async function Activity() {
  const a = await requireActor(), db = await getDb(), log = await orNotFound(activity(db, a)), sources = (await sourceHealth(db, a)).filter((s) => s.source !== "refresh");
  return (
    <Page title="Activity">
      <Section title="Price sources" action={<ActionButton variant="outline" action={updatePrices} done="Prices checked" busy="Updating, about 20 seconds">Update prices now</ActionButton>}>
        {sources.length ? <Card className="py-0"><ul className="divide-y">{sources.map((s) => <li key={s.source} className="flex flex-wrap items-center justify-between gap-2 px-(--card-spacing) py-3"><span><span className="font-medium">{sourceName[s.source] ?? s.source}</span><span className="block text-muted-foreground">{s.latestOn && `Latest price ${s.source === "comtrade_sesame" ? s.latestOn.slice(0, 4) : day(s.latestOn)} · `}{!s.lastOkAt ? "Has not worked yet" : s.error ? <span title={s.error}>Using the saved price</span> : `Checked ${moment(s.lastOkAt)}`}</span></span>{s.error ? <Badge variant="warning">Last try failed</Badge> : <Badge variant="success">Working</Badge>}</li>)}</ul></Card> : <Empty>Prices have not been fetched yet.</Empty>}
      </Section>
      <Section title="Everything that has happened"><Card className="py-0"><ol className="divide-y">{log.map((h) => <li key={h.id} className="px-(--card-spacing) py-3"><LogLine text={h.summary} meta={<>{h.dealId && <><Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/deals/${h.dealId}?tab=history`}>{h.investee} {h.reference}</Link><span className="sm:hidden"> · </span></>}<span className="sm:block">{h.actorName} · <span className="whitespace-nowrap">{moment(h.at)}</span></span></>} /></li>)}</ol></Card></Section>
    </Page>
  );
}
