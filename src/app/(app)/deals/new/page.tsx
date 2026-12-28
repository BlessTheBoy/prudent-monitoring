import Link from "next/link";
import { DealForm } from "@/components/forms/deal-form";
import { Empty, Page } from "@/components/parts";
import { getDb } from "@/db";
import type { Sector } from "@/domain/catalog";
import { organisations } from "@/server/queries";
import { orNotFound, requireActor } from "@/server/session";

export const metadata = { title: "New deal" };
export default async function NewDeal({ searchParams }: { searchParams: Promise<{ investee?: string }> }) {
  const a = await requireActor(), all = await orNotFound(organisations(await getDb(), a));
  const pick = (kind: string) => all.filter((o) => o.kind === kind).map((o) => ({ value: o.id, label: o.name }));
  const asked = (await searchParams).investee, investees = all.filter((o) => o.kind === "investee").map((o) => ({ value: o.id, label: o.name, sector: o.sector as Sector | null })), investors = pick("investor");
  return (
    <Page narrow title="New deal" crumbs={[{ href: "/", label: "Work" }]} description={<>Create it once you have checked the signed agreement. If the business is new, <Link className="font-medium text-primary underline underline-offset-4" href="/organisations/new?kind=investee">add its profile</Link> first.</>}>
      {investees.length && investors.length ? <DealForm chosen={investees.find((o) => o.value === asked)?.value} investees={investees} investors={investors} /> : <Empty>Add at least one investee and one investor profile first.</Empty>}
    </Page>
  );
}
