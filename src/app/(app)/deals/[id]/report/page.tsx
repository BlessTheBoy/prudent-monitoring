import { notFound } from "next/navigation";
import { ReportForm } from "@/components/forms/report-form";
import { Page } from "@/components/parts";
import { getDb } from "@/db";
import { day, quantity } from "@/domain/format";
import { isStaff } from "@/server/core";
import { dealView } from "@/server/queries";
import { isId, orNotFound, requireActor } from "@/server/session";

export const metadata = { title: "Monitoring report" };
export default async function ReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ id?: string }> }) {
  const a = await requireActor(), { id } = await params, reportId = (await searchParams).id;
  if (!isId(id) || !isStaff(a)) notFound();
  const v = await orNotFound(dealView(await getDb(), a, id));
  const r = reportId ? v.reports.find((x) => x.id === reportId && (x.status === "draft" || x.status === "returned")) : undefined;
  if (reportId && !r) notFound();
  const lines = (level: string) => r?.observations.filter((o) => o.level === level).map((o) => o.text).join("\n") ?? "";
  const checked = (milestoneId: string) => { const c = r?.milestones.find((x) => x.milestoneId === milestoneId); return c ? (c.achieved ? "yes" : "no") : ""; };
  return (
    <Page narrow title={r ? (r.version > 1 ? `Correct report, version ${r.version}` : "Edit report") : "New report"} crumbs={[{ href: "/", label: "Work" }, { href: `/deals/${id}?tab=reports`, label: v.investee.name }]} description={`${v.investee.name} · ${v.deal.reference}. Investors only see it after a manager verifies it.`}>
      <ReportForm key={r?.id ?? "new"} manager={a.role === "manager"} today={v.today} evidence={r?.evidence.map((f) => ({ id: f.id, filename: f.filename })) ?? []}
        metrics={v.metrics.map((m) => ({ name: m.name, unit: m.unit, hint: `Target ${quantity(m.expected, m.unit)} by ${day(m.dueOn)}.${m.value !== null ? ` Last verified: ${quantity(m.value, m.unit)}.` : ""}` }))}
        milestones={v.milestones.map((m) => ({ title: m.title, hint: `Due ${day(m.dueOn)}` }))}
        values={{ dealId: id, id: r?.id, intent: "submit", title: r?.title ?? "", visitedOn: r?.visitedOn ?? v.today, summary: r?.summary ?? "", notes: lines("note"), concerns: lines("concern"), remove: [], existing: r?.evidence.length ?? 0,
          readings: v.metrics.map((m) => ({ metricId: m.id, value: String(r?.readings.find((x) => x.metricId === m.id)?.value ?? "") })), milestones: v.milestones.map((m) => ({ milestoneId: m.id, state: checked(m.id) })) }} />
    </Page>
  );
}
