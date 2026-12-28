import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { Pending } from "@/components/app-shell";
import { CreateLoginDialog, ProfileForm } from "@/components/forms/short-forms";
import { Empty, Facts, Page, Section } from "@/components/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getDb } from "@/db";
import { SECTORS, type Sector } from "@/domain/catalog";
import { dealsOf, logins, organisations } from "@/server/queries";
import { isId, orNotFound, requireActor } from "@/server/session";

export const metadata = { title: "Profile" };
/** Also serves /organisations/new?kind=investee */
export default async function Organisation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ kind?: string; edit?: string }> }) {
  const a = await requireActor(), { id } = await params, db = await getDb(), isNew = id === "new";
  const o = (await orNotFound(organisations(db, a))).find((x) => x.id === id);
  if (!isNew && (!isId(id) || !o)) notFound();
  const asked = await searchParams, editing = !o || !!asked.edit;
  const kind = o?.kind ?? (asked.kind === "investor" ? "investor" : "investee"), people = o ? await logins(db, a, o.id) : [], deals = o ? await dealsOf(db, a, o.id) : [];
  return (
    <Page narrow title={!o ? `Add ${kind === "investee" ? "an investee" : "an investor"}` : editing ? "Edit profile" : o.name} crumbs={[{ href: "/organisations", label: "Profiles" }, ...(o && editing ? [{ href: `/organisations/${o.id}`, label: o.name }] : [])]} description={o && (kind === "investee" ? "Investee" : "Investor")}
      actions={!editing && <Button asChild variant="outline"><Link href={`/organisations/${o!.id}?edit=1`}>Edit profile</Link></Button>}>
      {editing ? <ProfileForm key={o?.id ?? kind} values={{ id: o?.id, kind, name: o?.name ?? "", registrationNumber: o?.registrationNumber ?? "", sector: o?.sector ?? "", contactEmail: o?.contactEmail ?? "", address: o?.address ?? "", description: o?.description ?? "" }} />
        : <Card><CardContent><Facts className="sm:grid-cols-2" rows={[["What they do", o!.description || null], ["Sector", o!.sector && SECTORS[o!.sector as Sector].label], ["Location", o!.address || null], ["Registration number", o!.registrationNumber || null], ["Contact email", o!.contactEmail || null]]} />
          {![o!.description, o!.sector, o!.address, o!.registrationNumber, o!.contactEmail].some(Boolean) && <p className="text-muted-foreground">No details have been added yet.</p>}</CardContent></Card>}
      {o && !editing && <Section title="Deals" action={kind === "investee" && <Button asChild variant="outline"><Link href={`/deals/new?investee=${o.id}`}><PlusIcon data-icon="inline-start" />New deal</Link></Button>}>
        {deals.length ? <Card className="py-0"><ul className="divide-y">{deals.map((d) => <li key={d.id}><Link href={`/deals/${d.id}`} className="relative flex items-center justify-between gap-3 px-(--card-spacing) py-3 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted"><span><span className="font-medium">{kind === "investee" ? d.reference : d.investee}</span><span className="block text-muted-foreground">{d.activity}</span></span><span className="flex shrink-0 items-center gap-2"><Badge variant={d.status === "draft" ? "warning" : "outline"}>{{ draft: "Being set up", live: "Live", closed: "Closed" }[d.status]}</Badge><ChevronRightIcon className="size-4 text-muted-foreground" /></span><Pending /></Link></li>)}</ul></Card>
          : <Empty>{kind === "investee" ? "No deals yet. Start one once you have checked the signed agreement." : "Not part of any deal yet. Add them when you create a deal. A manager can also add them to a deal later."}</Empty>}
      </Section>}
      {o && !editing && <Section title="Logins" action={a.role === "manager" && <CreateLoginDialog organisationId={o.id} organisation={o.name} />}>
        {people.length ? <Card className="py-0"><ul className="divide-y">{people.map((u) => <li key={u.id} className="px-(--card-spacing) py-3"><span className="font-medium">{u.name}</span><span className="block text-muted-foreground">{u.email}</span></li>)}</ul></Card> : <Empty>Nobody here can sign in yet.</Empty>}
        {a.role !== "manager" && <p className="text-sm text-muted-foreground">Only a manager can create logins.</p>}
      </Section>}
    </Page>
  );
}
