import { notFound } from "next/navigation";
import { RepaymentForm } from "@/components/forms/repayment-form";
import { Page } from "@/components/parts";
import { getDb } from "@/db";
import { isStaff } from "@/server/core";
import { dealView } from "@/server/queries";
import { isId, orNotFound, requireActor } from "@/server/session";

export const metadata = { title: "Record payment" };
export default async function Repayment({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor(), { id } = await params;
  if (!isId(id) || !isStaff(a)) notFound();
  const v = await orNotFound(dealView(await getDb(), a, id));
  return (
    <Page narrow title="Record payment" crumbs={[{ href: "/", label: "Work" }, { href: `/deals/${id}?tab=money`, label: v.investee.name }]} description={`${v.investee.name} · ${v.deal.reference}. It counts once a manager verifies it.`}>
      <RepaymentForm dealId={id} pending={v.pendingPrincipal} today={v.today} stakes={v.access.map((s) => ({ id: s.stakeId, investor: s.investor, deployed: s.deployed, outstanding: s.outstanding }))} />
    </Page>
  );
}
