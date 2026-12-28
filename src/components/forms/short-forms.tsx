"use client";
/** The short, fixed forms. These use React Hook Form; the ones with rows that grow and shrink use TanStack Form. */
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type DefaultValues, type FieldValues, type UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import * as act from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { canPriceAlert, SECTORS } from "@/domain/catalog";
import * as s from "@/domain/schemas";
import { Bound, FormError, MoneyField, PasswordField, SelectField, SubmitButton, TextareaField, TextField, type Option } from "./fields";
import { useSend, useUnsavedWarning } from "./use-send";

/** Checks with the shared rules, but sends what was typed. The server converts it itself, so it never trusts a converted number. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function useRules<V extends FieldValues>(rules: z.ZodType<any, V>, defaultValues: DefaultValues<V>): UseFormReturn<V> {
  return useForm<V>({ resolver: zodResolver(rules, undefined, { raw: true }), defaultValues, mode: "onTouched" });
}
const sectorOptions: Option[] = Object.entries(SECTORS).map(([value, x]) => ({ value, label: x.label }));

export function LoginForm() {
  const { control, handleSubmit } = useRules(s.signInForm, { email: "", password: "" }), { error, pending, send } = useSend();
  return (
    <form noValidate onSubmit={handleSubmit((v) => send(() => act.login(v)))}>
      <FieldGroup>
        <Bound control={control} name="email">{(b) => <TextField b={b} label="Email" type="email" autoComplete="username" />}</Bound>
        <Bound control={control} name="password">{(b) => <PasswordField b={b} label="Password" autoComplete="current-password" />}</Bound>
        <FormError>{error}</FormError>
        <SubmitButton pending={pending} className="w-full">Sign in</SubmitButton>
      </FieldGroup>
    </form>
  );
}

export function ProfileForm({ values }: { values: z.input<typeof s.organisationForm> }) {
  const { control, handleSubmit, formState } = useRules(s.organisationForm, values), { error, pending, send } = useSend();
  useUnsavedWarning(formState.isDirty);
  return (
    <form noValidate onSubmit={handleSubmit((v) => send(() => act.saveOrganisation(v), "Profile saved"))}>
      <Card>
        <CardHeader><CardTitle><h2>Details</h2></CardTitle></CardHeader>
        <CardContent><FieldGroup className="grid md:grid-cols-2">
          <Bound control={control} name="name">{(b) => <TextField b={b} label="Name" />}</Bound>
          <Bound control={control} name="registrationNumber">{(b) => <TextField b={b} label="Company registration number" hint="Stops the same business being added twice." />}</Bound>
          {values.kind === "investee" && <Bound control={control} name="sector">{(b) => <SelectField b={b} label="Sector" none="Not set" options={sectorOptions} />}</Bound>}
          <Bound control={control} name="contactEmail">{(b) => <TextField b={b} label="Contact email" type="email" />}</Bound>
          <Bound control={control} name="address">{(b) => <TextField b={b} label="Location" />}</Bound>
          <Bound control={control} name="description">{(b) => <TextareaField b={b} label="What they do" className="md:col-span-2" />}</Bound>
        </FieldGroup></CardContent>
        <CardFooter className="flex-col items-start gap-3"><FormError>{error}</FormError><SubmitButton pending={pending}>Save profile</SubmitButton></CardFooter>
      </Card>
    </form>
  );
}

export function TermsForm({ values, commodity }: { values: z.input<typeof s.termsForm>; commodity: string | null }) {
  const { control, handleSubmit, formState } = useRules(s.termsForm, values), { error, pending, send } = useSend();
  useUnsavedWarning(formState.isDirty);
  return (
    <form noValidate onSubmit={handleSubmit((v) => send(() => act.updateDeal(v), "Terms updated"))}>
      <Card>
        <CardContent><FieldGroup className="grid md:grid-cols-2">
          <Bound control={control} name="activity">{(b) => <TextField b={b} label="Commercial activity" className="md:col-span-2" />}</Bound>
          <Bound control={control} name="startsOn">{(b) => <TextField b={b} label="Start date" type="date" />}</Bound>
          <Bound control={control} name="endsOn">{(b) => <TextField b={b} label="End date" type="date" />}</Bound>
          <Bound control={control} name="repaymentTerms">{(b) => <TextareaField b={b} label="Repayment terms" className="md:col-span-2" />}</Bound>
          <Bound control={control} name="buyPrice">{(b) => <MoneyField b={b} label="Planned buying price per tonne (optional)" />}</Bound>
          <Bound control={control} name="sellPrice">{(b) => <MoneyField b={b} label="Planned selling price per tonne (optional)" />}</Bound>
          {canPriceAlert(commodity) && <Bound control={control} name="priceAlertPct">{(b) => <TextField b={b} label="Price alert limit" unit="%" inputMode="decimal" hint="Raise an alert when the market price falls this far below the planned selling price." />}</Bound>}
        </FieldGroup></CardContent>
        <CardFooter className="flex-col items-start gap-3"><FormError>{error}</FormError><SubmitButton pending={pending}>Save changes</SubmitButton></CardFooter>
      </Card>
    </form>
  );
}

/** A form in a dialog. It starts fresh each time it opens, because closing it removes it from the page. */
type Shown = { trigger: string; title: string; description?: string; variant?: React.ComponentProps<typeof Button>["variant"] };
function FormDialog({ trigger, title, description, variant = "outline", children }: Shown & { children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant={variant}>{trigger}</Button></DialogTrigger>
      <DialogContent aria-describedby={description ? undefined : ""} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{title}</DialogTitle>{description && <DialogDescription>{description}</DialogDescription>}</DialogHeader>
        {children(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  );
}
const Buttons = ({ pending, children }: { pending: boolean; children: React.ReactNode }) => <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose><SubmitButton pending={pending}>{children}</SubmitButton></DialogFooter>;

const reasonActions = {
  sendBack: { action: act.returnReport, done: "Report sent back" }, reject: { action: act.returnRepayment, done: "Payment rejected" },
  closeAlert: { action: act.resolveAlert, done: "Alert closed" }, correct: { action: act.amendReport, done: "Correction started" },
} as const;
type ReasonProps = Shown & { id: string; label: string; button: string } & ({ rule: "sendBack" | "reject" | "closeAlert"; dealId?: undefined } | { rule: "correct"; dealId: string });
/** For steps that need a written reason: send back, reject, close, correct. */
export function ReasonDialog(p: ReasonProps) { return <FormDialog {...p}>{(close) => <ReasonForm {...p} close={close} />}</FormDialog>; }
function ReasonForm({ id, label, button, rule, dealId, close }: ReasonProps & { close: () => void }) {
  const { control, handleSubmit } = useRules(s.reasonForm(rule), { id, reason: "" }), { error, pending, send } = useSend();
  return (
    <form noValidate onSubmit={handleSubmit((v) => send(() => (rule === "correct" ? act.amendReport(dealId, v) : reasonActions[rule].action(v)), reasonActions[rule].done, close))}>
      <FieldGroup><Bound control={control} name="reason">{(b) => <TextareaField b={b} label={label} />}</Bound><FormError>{error}</FormError><Buttons pending={pending}>{button}</Buttons></FieldGroup>
    </form>
  );
}

export const RaiseAlertDialog = ({ dealId }: { dealId: string }) => <FormDialog trigger="Raise an alert" title="Raise an alert" description="The investee and every investor on this deal will see it and be notified.">{(close) => <RaiseAlertForm {...{ dealId, close }} />}</FormDialog>;
function RaiseAlertForm({ dealId, close }: { dealId: string; close: () => void }) {
  const { control, handleSubmit } = useRules(s.alertInput, { dealId, title: "", detail: "" }), { error, pending, send } = useSend();
  return (
    <form noValidate onSubmit={handleSubmit((v) => send(() => act.raiseAlert(v), "Alert raised", close))}>
      <FieldGroup><Bound control={control} name="title">{(b) => <TextField b={b} label="Title" />}</Bound><Bound control={control} name="detail">{(b) => <TextareaField b={b} label="What happened?" />}</Bound>
        <FormError>{error}</FormError><Buttons pending={pending}>Raise alert</Buttons></FieldGroup>
    </form>
  );
}

type AdviceProps = { dealId: string; alertId?: string };
export const AdviceDialog = (p: AdviceProps) => <FormDialog trigger={p.alertId ? "Recommend an action" : "Add recommendation"} title="Recommend an action" description="It's saved as a draft. Others see it once a manager publishes it.">{(close) => <AdviceForm {...p} close={close} />}</FormDialog>;
function AdviceForm({ dealId, alertId, close }: AdviceProps & { close: () => void }) {
  const { control, handleSubmit } = useRules(s.recommendationInput, { dealId, alertId, action: "", owner: "investee", dueOn: "" }), { error, pending, send } = useSend();
  return (
    <form noValidate onSubmit={handleSubmit((v) => send(() => act.draftRecommendation(v), "Draft saved", close))}>
      <FieldGroup>
        <Bound control={control} name="action">{(b) => <TextareaField b={b} label="What should happen?" />}</Bound>
        <FieldGroup className="grid sm:grid-cols-2">
          <Bound control={control} name="owner">{(b) => <SelectField b={b} label="Who should act?" options={[{ value: "investee", label: "Investee" }, { value: "investor", label: "Investor" }, { value: "prudent", label: "Prudent" }]} />}</Bound>
          <Bound control={control} name="dueOn">{(b) => <TextField b={b} label="By when (optional)" type="date" />}</Bound>
        </FieldGroup>
        <FormError>{error}</FormError><Buttons pending={pending}>Save draft</Buttons>
      </FieldGroup>
    </form>
  );
}

type StakeProps = { dealId: string; live: boolean; investors: Option[] };
export const AddInvestorDialog = (p: StakeProps) => <FormDialog trigger="Add an investor" title="Add an investor" description={p.live ? "They will see this deal and be notified straight away." : "They can see this deal as soon as it's live."}>{(close) => <StakeForm {...p} close={close} />}</FormDialog>;
function StakeForm({ dealId, investors, close }: StakeProps & { close: () => void }) {
  const { control, handleSubmit } = useRules(s.stakeForm, { dealId, investorId: "", amount: "", agreementRef: "" }), { error, pending, send } = useSend();
  return (
    <form noValidate onSubmit={handleSubmit((v) => send(() => act.addStake(v), "Investor added", close))}>
      <FieldGroup>
        <Bound control={control} name="investorId">{(b) => <SelectField b={b} label="Investor" options={investors} />}</Bound>
        <Bound control={control} name="amount">{(b) => <MoneyField b={b} label="Amount invested" placeholder="100,000,000" />}</Bound>
        <Bound control={control} name="agreementRef">{(b) => <TextField b={b} label="Agreement reference" />}</Bound>
        <FormError>{error}</FormError><Buttons pending={pending}>Add investor</Buttons>
      </FieldGroup>
    </form>
  );
}

export const CreateLoginDialog = ({ organisationId, organisation }: { organisationId: string; organisation: string }) => <FormDialog trigger="Create login" title="Create a login" description={`This person will see everything ${organisation} is allowed to see.`}>{(close) => <CreateLoginForm {...{ organisationId, close }} />}</FormDialog>;
function CreateLoginForm({ organisationId, close }: { organisationId: string; close: () => void }) {
  const { control, handleSubmit } = useRules(s.loginInput, { organisationId, name: "", email: "", password: "" }), { error, pending, send } = useSend();
  return (
    <form noValidate onSubmit={handleSubmit((v) => send(() => act.createLogin(v), "Login created", close))}>
      <FieldGroup>
        <Bound control={control} name="name">{(b) => <TextField b={b} label="Person's name" autoComplete="off" />}</Bound>
        <Bound control={control} name="email">{(b) => <TextField b={b} label="Email" type="email" autoComplete="off" />}</Bound>
        <Bound control={control} name="password">{(b) => <PasswordField b={b} label="Temporary password" autoComplete="new-password" hint="At least 10 characters. Share it privately." />}</Bound>
        <FormError>{error}</FormError><Buttons pending={pending}>Create login</Buttons>
      </FieldGroup>
    </form>
  );
}
export const FormCard = ({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) => <Card><CardHeader><CardTitle><h2>{title}</h2></CardTitle>{description && <CardDescription>{description}</CardDescription>}</CardHeader><CardContent>{children}</CardContent></Card>;
