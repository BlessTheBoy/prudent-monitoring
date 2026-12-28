"use client";
import { useRef } from "react";
import { revalidateLogic, useForm, useStore } from "@tanstack/react-form";
import type { z } from "zod";
import { recordRepayment } from "@/app/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldGroup } from "@/components/ui/field";
import { defaultSplit } from "@/domain/calc";
import { naira } from "@/domain/format";
import { repaymentForm, toKobo } from "@/domain/schemas";
import { bind, CheckField, FilesField, focusFirstError, submitNow, FormError, MoneyField, SubmitButton, TextField } from "./fields";
import { FormCard } from "./short-forms";
import { useSend, useUnsavedWarning } from "./use-send";

type Values = z.input<typeof repaymentForm>;
type Stake = { id: string; investor: string; deployed: number; outstanding: number };
const typed = (kobo: number) => (kobo / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function RepaymentForm({ dealId, today, stakes, pending: waiting }: { dealId: string; today: string; stakes: Stake[]; /** Principal recorded but not verified yet. */ pending: number }) {
  const { error, pending, send } = useSend(), ref = useRef<HTMLFormElement>(null);
  const owed = stakes.reduce((n, x) => n + x.outstanding, 0);
  const split = (principal: string, profit: string) => { const parts = defaultSplit(toKobo(principal), toKobo(profit), stakes); return stakes.map((x, i) => ({ stakeId: x.id, principal: typed(parts[i]!.principal), profit: typed(parts[i]!.profit) })); };
  const form = useForm({
    defaultValues: { dealId, principal: "", profit: "", paidOn: today, reference: "", custom: false, allocations: split("", ""), files: [] } as Values,
    validationLogic: revalidateLogic({ mode: "blur", modeAfterSubmission: "change" }), validators: { onDynamic: repaymentForm },
    onSubmit: ({ value }) => send(() => recordRepayment(value), "Payment recorded"),
    onSubmitInvalid: () => focusFirstError(ref.current),
  });
  const { principal, profit, custom } = useStore(form.store, (x) => x.values), paying = toKobo(principal), over = paying > owed;
  useUnsavedWarning(useStore(form.store, (x) => x.isDirty));
  // A new total, or ticking the box, starts again from each investor's share.
  const refill = { onChange: () => form.setFieldValue("allocations", split(form.state.values.principal, form.state.values.profit)) };
  return (
    <form ref={ref} noValidate className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); void submitNow(form); }}>
      <FormCard title="Amount"><FieldGroup className="grid items-start md:grid-cols-2">
        <form.Field name="principal" listeners={refill}>{(f) => <MoneyField b={bind(f)} label="Principal" placeholder="25,000,000" hint={`${naira(owed)} is outstanding.`} />}</form.Field>
        <form.Field name="profit" listeners={refill}>{(f) => <MoneyField b={bind(f)} label="Profit" placeholder="0" hint="Doesn't reduce the outstanding principal." />}</form.Field>
        {waiting > 0 && <Alert role={undefined} variant="warning" className="md:col-span-2"><AlertDescription>Another {naira(waiting)} of principal is already recorded and waiting for verification. Make sure this isn't the same payment.</AlertDescription></Alert>}
        {paying > 0 && <Alert role={undefined} aria-live="polite" variant={over ? "destructive" : "info"} className="md:col-span-2"><AlertDescription>{over ? `That's ${naira(paying - owed)} more principal than is outstanding. If the extra is profit, enter it under Profit.` : paying === owed ? "Once verified, all the principal will be repaid." : `Once verified, ${naira(owed - paying)} of principal will still be outstanding.`}</AlertDescription></Alert>}
      </FieldGroup></FormCard>
      {stakes.length > 1 && <FormCard title="Split between investors" description="Worked out for you. Change it only if an agreement says otherwise."><FieldGroup>
        <form.Field name="custom" listeners={refill}>{(f) => <CheckField b={bind(f)} label="The agreements set a different split" />}</form.Field>
        {custom ? stakes.map((x, i) => <div key={x.id} className="grid items-start gap-4 md:grid-cols-[1fr_1fr_1fr]"><p className="font-medium md:pt-7">{x.investor}<span className="figure block text-sm font-normal text-muted-foreground">{naira(x.outstanding)} still owed</span></p>
          <form.Field name={`allocations[${i}].principal`}>{(f) => <MoneyField b={bind(f)} label="Principal" />}</form.Field>
          <form.Field name={`allocations[${i}].profit`}>{(f) => <MoneyField b={bind(f)} label="Profit" />}</form.Field></div>)
          : <form.Subscribe selector={(x) => x.values.allocations}>{(rows) => <ul className="figure flex flex-col divide-y">{rows.map((r, i) => <li key={r.stakeId} className="flex flex-wrap justify-between gap-2 py-2"><span className="font-medium">{stakes[i]!.investor}</span><span>₦{r.principal} principal, ₦{r.profit} profit</span></li>)}</ul>}</form.Subscribe>}
      </FieldGroup></FormCard>}
      <FormCard title="Payment"><FieldGroup className="grid items-start md:grid-cols-2">
        <form.Field name="paidOn">{(f) => <TextField b={bind(f)} label="Payment date" type="date" max={today} />}</form.Field>
        <form.Field name="reference">{(f) => <TextField b={bind(f)} label="Bank reference" autoComplete="off" />}</form.Field>
        <form.Field name="files">{(f) => <FilesField b={bind(f)} label="Proof of payment" hint="A bank receipt or payment advice, up to 3.5 MB." className="md:col-span-2" />}</form.Field>
      </FieldGroup></FormCard>
      <FormError>{error}</FormError>
      <SubmitButton pending={pending} className="self-start">Record payment</SubmitButton>
    </form>
  );
}
