import { notFound } from "next/navigation";
import { TermsForm } from "@/components/forms/short-forms";
import { Page } from "@/components/parts";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { getDb } from "@/db";
import { isStaff } from "@/server/core";
import { dealView } from "@/server/queries";
import { isId, orNotFound, requireActor } from "@/server/session";

export const metadata = { title: "Edit terms" };
const typed = (k: number | null) => (k === null ? "" : (k / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }));
export default async function EditDeal({ params }: { params: Promise<{ id: string }> }) {
  const a = await requireActor(), { id } = await params;
  if (!isId(id) || !isStaff(a)) notFound();
  const { deal: d, investee } = await orNotFound(dealView(await getDb(), a, id));
  // Said here rather than sent back to the deal: it may go live while an agent still has this page open.
  const locked = d.status === "closed" ? "This deal is closed, so its terms can't be changed." : d.status === "live" && a.role !== "manager" ? "This deal is live, so only a manager can change its terms." : null;
  return (
    <Page narrow title="Edit terms" crumbs={[{ href: "/", label: "Work" }, { href: `/deals/${id}`, label: investee.name }]} description={`${investee.name} · ${d.reference}${locked ? "" : ". Changes show in the history."}`}>
      {locked ? <Alert role={undefined} variant="info"><AlertTitle>{locked}</AlertTitle></Alert> : <TermsForm commodity={d.commodity} values={{ id, activity: d.activity, startsOn: d.startsOn, endsOn: d.endsOn, repaymentTerms: d.repaymentTerms, buyPrice: typed(d.buyPriceKobo), sellPrice: typed(d.sellPriceKobo), priceAlertPct: String(d.priceAlertPct) }} />}
    </Page>
  );
}
