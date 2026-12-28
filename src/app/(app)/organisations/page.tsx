import Link from "next/link";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { Pending } from "@/components/app-shell";
import { Empty, Page, Section } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getDb } from "@/db";
import { SECTORS, type Sector } from "@/domain/catalog";
import { organisations } from "@/server/queries";
import { orNotFound, requireActor } from "@/server/session";

export const metadata = { title: "Profiles" };
export default async function Organisations() {
  const a = await requireActor(), all = await orNotFound(organisations(await getDb(), a));
  return (
    <Page title="Profiles"><div className="grid items-start gap-8 @3xl/main:grid-cols-2">{(["investee", "investor"] as const).map((kind) => { const rows = all.filter((o) => o.kind === kind); return (
      <Section key={kind} title={kind === "investee" ? "Investees" : "Investors"} action={<Button asChild variant="outline"><Link href={`/organisations/new?kind=${kind}`}><PlusIcon data-icon="inline-start" />Add {kind}</Link></Button>}>
        {rows.length ? <Card className="py-0"><ul className="divide-y">{rows.map((o) => <li key={o.id}><Link href={`/organisations/${o.id}`} className="relative flex items-center justify-between gap-3 px-(--card-spacing) py-3 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted"><span><span className="font-medium">{o.name}</span><span className="block text-muted-foreground">{[o.sector && SECTORS[o.sector as Sector].label, o.address].filter(Boolean).join(" · ") || "No details yet"}</span></span><ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" /><Pending /></Link></li>)}</ul></Card> : <Empty>No {kind}s yet.</Empty>}
      </Section>); })}</div></Page>
  );
}
