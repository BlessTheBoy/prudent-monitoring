"use client";
import { useRef, useState } from "react";
import { revalidateLogic, useForm, useStore } from "@tanstack/react-form";
import { ChevronRightIcon, PlusIcon, Trash2Icon } from "lucide-react";
import type { z } from "zod";
import { createDeal } from "@/app/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { FieldError, FieldGroup } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { canPriceAlert, COMMODITIES, SECTORS, type Sector } from "@/domain/catalog";
import { dealForm } from "@/domain/schemas";
import { bind, focusFirstError, submitNow, FormError, MoneyField, SelectField, SubmitButton, TextareaField, TextField, type Option } from "./fields";
import { FormCard } from "./short-forms";
import { useSend, useUnsavedWarning } from "./use-send";

type Values = z.input<typeof dealForm>;
/** Suggested targets, naming the goods when they are known: "Soybeans bought". */
const targetsFor = (sector: Sector, commodity: string): Values["metrics"] => SECTORS[sector].metrics.map((m) => {
  const goods = sector === "general_commerce" ? undefined : COMMODITIES[commodity]?.label;
  return { ...m, name: goods ? `${goods} ${m.name.toLowerCase()}` : m.name, expected: "", dueOn: "", limitPct: "10" };
});
const stake = { investorId: "", amount: "", agreementRef: "" }, milestone = { title: "", dueOn: "" };
const start: Values = {
  investeeId: "", sector: "commodity_trading", commodity: "", activity: "", startsOn: "", endsOn: "", repaymentTerms: "", buyPrice: "", sellPrice: "", priceAlertPct: "10",
  stakes: [stake], metrics: targetsFor("commodity_trading", ""), milestones: [milestone],
};
const options = (all: Record<string, { label: string }>): Option[] => Object.entries(all).map(([value, x]) => ({ value, label: x.label }));

type Investee = Option & { sector: Sector | null };
export function DealForm({ investees, investors, chosen }: { investees: Investee[]; investors: Option[]; /** The investee whose profile this was started from. */ chosen?: string }) {
  const { error, pending, send } = useSend(), ref = useRef<HTMLFormElement>(null);
  const [first] = useState<Values>(() => {
    const sector = investees.find((x) => x.value === chosen)?.sector;
    return { ...start, investeeId: chosen ?? "", ...(sector && { sector, metrics: targetsFor(sector, "") }) };
  });
  const form = useForm({
    defaultValues: first, validationLogic: revalidateLogic({ mode: "blur", modeAfterSubmission: "change" }), validators: { onDynamic: dealForm },
    onSubmit: ({ value }) => send(() => createDeal(value), "Deal created"),
    onSubmitInvalid: () => focusFirstError(ref.current),
  });
  useUnsavedWarning(useStore(form.store, (x) => x.isDirty));
  const sector = useStore(form.store, (x) => x.values.sector) as Sector, commodity = useStore(form.store, (x) => x.values.commodity);
  // New suggestions replace the targets only while nobody has typed in them.
  const [suggested, setSuggested] = useState(first.metrics), stale = JSON.stringify(suggested) !== JSON.stringify(targetsFor(sector, commodity));
  const suggest = (force = false) => {
    const { metrics, ...v } = form.state.values, next = targetsFor(v.sector as Sector, v.commodity);
    if (force || JSON.stringify(metrics) === JSON.stringify(suggested)) { form.setFieldValue("metrics", next); setSuggested(next); }
  };
  return (
    <form ref={ref} noValidate className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); void submitNow(form); }}>
      <FormCard title="The deal"><FieldGroup className="grid md:grid-cols-2">
        <form.Field name="investeeId" listeners={{ onChange: ({ value }) => { const known = investees.find((x) => x.value === value)?.sector; if (known) form.setFieldValue("sector", known); } }}>{(f) => <SelectField b={bind(f)} label="Investee" options={investees} />}</form.Field>
        <form.Field name="sector" listeners={{ onChange: () => suggest() }}>{(f) => <SelectField b={bind(f)} label="Sector" options={options(SECTORS)} />}</form.Field>
        <form.Field name="commodity" listeners={{ onChange: () => suggest() }}>{(f) => <SelectField b={bind(f)} label="Commodity price to follow" none="None" options={options(COMMODITIES)} className="md:col-span-2" />}</form.Field>
        <form.Field name="activity">{(f) => <TextField b={bind(f)} label="Commercial activity" placeholder="Buy 100 tonnes of sesame and sell it to an exporter" className="md:col-span-2" />}</form.Field>
        <form.Field name="startsOn">{(f) => <TextField b={bind(f)} label="Start date" type="date" />}</form.Field>
        <form.Field name="endsOn">{(f) => <TextField b={bind(f)} label="End date" type="date" />}</form.Field>
        <form.Field name="repaymentTerms">{(f) => <TextareaField b={bind(f)} label="Repayment terms" rows={2} className="md:col-span-2" />}</form.Field>
        <form.Field name="buyPrice">{(f) => <MoneyField b={bind(f)} label="Planned buying price per tonne (optional)" />}</form.Field>
        <form.Field name="sellPrice">{(f) => <MoneyField b={bind(f)} label="Planned selling price per tonne (optional)" />}</form.Field>
        {canPriceAlert(commodity) && <form.Field name="priceAlertPct">{(f) => <TextField b={bind(f)} label="Price alert limit" unit="%" inputMode="decimal" hint="Raise an alert when the market price falls this far below the planned selling price." />}</form.Field>}
      </FieldGroup></FormCard>

      <form.Field name="stakes" mode="array">{(rows) => (
        <FormCard title="Investors" description="Investors never see each other's names."><FieldGroup>
          {rows.state.value.map((_, i) => <div key={i} className="flex flex-col gap-4">{i > 0 && <Separator />}<div className="grid items-start gap-4 md:grid-cols-3">
            <form.Field name={`stakes[${i}].investorId`}>{(f) => <SelectField b={bind(f)} label="Investor" options={investors} />}</form.Field>
            <form.Field name={`stakes[${i}].amount`}>{(f) => <MoneyField b={bind(f)} label="Amount invested" placeholder="100,000,000" />}</form.Field>
            <form.Field name={`stakes[${i}].agreementRef`}>{(f) => <TextField b={bind(f)} label="Agreement reference" />}</form.Field>
          </div>{rows.state.value.length > 1 && <Remove what="investor" onClick={() => rows.removeValue(i)} />}</div>)}
          {bind(rows).error && <FieldError>{bind(rows).error}</FieldError>}
          <Add onClick={() => rows.pushValue(stake)}>Add another investor</Add>
        </FieldGroup></FormCard>)}</form.Field>

      <form.Field name="metrics" mode="array">{(rows) => (
        <FormCard title="Targets" description={`Suggested for ${SECTORS[sector].label.toLowerCase()}. Change or remove any.`}><FieldGroup>
          {stale && <Alert role={undefined} variant="info"><AlertDescription className="flex flex-wrap items-center justify-between gap-3">You have already edited these targets, so they were kept.<Button type="button" variant="outline" size="sm" onClick={() => suggest(true)}>Use the {SECTORS[sector].label.toLowerCase()} suggestions</Button></AlertDescription></Alert>}
          {rows.state.value.map((_, i) => <div key={i} className="flex flex-col gap-4">{i > 0 && <Separator />}
            <div className="grid grid-cols-2 items-start gap-4 md:grid-cols-[2fr_1fr_1fr_1.5fr]">
              <form.Field name={`metrics[${i}].name`}>{(f) => <TextField b={bind(f)} label="Measure" className="col-span-2 md:col-span-1" />}</form.Field>
              <form.Field name={`metrics[${i}].expected`}>{(f) => <TextField b={bind(f)} label="Target" inputMode="decimal" />}</form.Field>
              <form.Field name={`metrics[${i}].unit`}>{(f) => <TextField b={bind(f)} label="Unit" />}</form.Field>
              <form.Field name={`metrics[${i}].dueOn`}>{(f) => <TextField b={bind(f)} label="Due date" type="date" className="col-span-2 md:col-span-1" />}</form.Field>
            </div>
            <form.Field name={`metrics[${i}].limitPct`}>{(limit) => (
              <AlertSettings broken={!!bind(limit).error} remove={rows.state.value.length > 1 && <Remove what="target" onClick={() => rows.removeValue(i)} />}>
                <div className="grid items-start gap-4 md:grid-cols-2">
                  <form.Field name={`metrics[${i}].badDirection`}>{(f) => <SelectField b={bind(f)} label="Problem if" options={[{ value: "below", label: "Below target" }, { value: "above", label: "Above target" }]} />}</form.Field>
                  <TextField b={bind(limit)} label="Alert limit" unit="%" inputMode="decimal" />
                </div>
                <p className="text-sm text-muted-foreground">Raises an alert once the target is due and the amount is further off than this.</p>
              </AlertSettings>)}</form.Field>
          </div>)}
          {bind(rows).error && <FieldError>{bind(rows).error}</FieldError>}
          <Add onClick={() => rows.pushValue({ name: "", stage: "obtain", unit: "tonnes", badDirection: "below", expected: "", dueOn: "", limitPct: "10" })}>Add a target</Add>
        </FieldGroup></FormCard>)}</form.Field>

      <form.Field name="milestones" mode="array">{(rows) => (
        <FormCard title="Milestones (optional)" description="Reached or not, such as “Export buyer signed”."><FieldGroup>
          {rows.state.value.map((_, i) => <div key={i} className="flex flex-col gap-4">{i > 0 && <Separator />}<div className="grid items-start gap-4 md:grid-cols-[2fr_1fr]">
            <form.Field name={`milestones[${i}].title`}>{(f) => <TextField b={bind(f)} label="Milestone" />}</form.Field>
            <form.Field name={`milestones[${i}].dueOn`}>{(f) => <TextField b={bind(f)} label="Due date" type="date" />}</form.Field>
          </div><Remove what="milestone" onClick={() => rows.removeValue(i)} /></div>)}
          <Add onClick={() => rows.pushValue(milestone)}>Add a milestone</Add>
        </FieldGroup></FormCard>)}</form.Field>

      <FormError>{error}</FormError>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><SubmitButton pending={pending}>Create deal</SubmitButton><p className="text-sm text-muted-foreground">Only Prudent sees it until a manager makes it live.</p></div>
    </form>
  );
}
const Add = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => <Button type="button" variant="outline" className="self-start" onClick={onClick}><PlusIcon data-icon="inline-start" />{children}</Button>;
const Remove = ({ what, onClick }: { what: string; onClick: () => void }) => <Button type="button" variant="ghost" size="sm" className="self-end text-muted-foreground" onClick={onClick}><Trash2Icon data-icon="inline-start" />Remove {what}</Button>;
/** Folded away until needed, and always open when something inside needs fixing. */
function AlertSettings({ broken, remove, children }: { broken: boolean; remove: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open || broken} onOpenChange={setOpen} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><CollapsibleTrigger asChild><Button type="button" variant="ghost" size="sm" className="group/fold -ml-2"><ChevronRightIcon data-icon="inline-start" className="transition-transform group-data-[state=open]/fold:rotate-90" />Alert settings</Button></CollapsibleTrigger>{remove}</div>
      <CollapsibleContent className="flex flex-col gap-3 rounded-lg bg-muted/50 p-4">{children}</CollapsibleContent>
    </Collapsible>
  );
}
