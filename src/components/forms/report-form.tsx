"use client";
import { useRef } from "react";
import { revalidateLogic, useForm, useStore } from "@tanstack/react-form";
import type { z } from "zod";
import { saveReport } from "@/app/actions";
import { FieldGroup } from "@/components/ui/field";
import { reportForm } from "@/domain/schemas";
import { bind, CheckField, FilesField, focusFirstError, submitNow, FormError, SelectField, SubmitButton, TextareaField, TextField } from "./fields";
import { FormCard } from "./short-forms";
import { useSend, useUnsavedWarning } from "./use-send";

export type ReportValues = z.input<typeof reportForm>;
type Props = {
  values: Omit<ReportValues, "files">; today: string; manager: boolean;
  metrics: { name: string; hint: string; unit: string }[]; milestones: { title: string; hint: string }[]; evidence: { id: string; filename: string }[];
};
export function ReportForm({ values, today, manager, metrics, milestones, evidence }: Props) {
  const { error, pending, send } = useSend(), ref = useRef<HTMLFormElement>(null);
  const form = useForm({
    defaultValues: { ...values, files: [] } as ReportValues, validationLogic: revalidateLogic({ mode: "blur", modeAfterSubmission: "change" }), validators: { onDynamic: reportForm },
    onSubmit: ({ value }) => send(() => saveReport(value), value.intent === "submit" ? manager ? "Ready for you to verify" : "Sent to a manager" : "Draft saved"),
    onSubmitInvalid: () => focusFirstError(ref.current),
  });
  useUnsavedWarning(useStore(form.store, (x) => x.isDirty));
  const intent = useStore(form.store, (x) => x.values.intent);
  const save = (next: ReportValues["intent"]) => { form.setFieldValue("intent", next, { dontUpdateMeta: true }); void submitNow(form); };
  return (
    <form ref={ref} noValidate className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); save("submit"); }}>
      <FormCard title="The visit"><FieldGroup className="grid md:grid-cols-2">
        <form.Field name="title">{(f) => <TextField b={bind(f)} label="Title" placeholder="Kano warehouse inspection" />}</form.Field>
        <form.Field name="visitedOn">{(f) => <TextField b={bind(f)} label="Visit date" type="date" max={today} />}</form.Field>
        <form.Field name="summary">{(f) => <TextareaField b={bind(f)} label="What did you find?" rows={4} className="md:col-span-2" />}</form.Field>
      </FieldGroup></FormCard>
      <FormCard title="Verified amounts" description="Totals so far. Leave blank anything you did not check."><FieldGroup className="grid items-start md:grid-cols-2">
        {metrics.map((m, i) => <form.Field key={i} name={`readings[${i}].value`}>{(f) => <TextField b={bind(f)} label={m.name} hint={m.hint} unit={m.unit} inputMode="decimal" />}</form.Field>)}
      </FieldGroup></FormCard>
      {milestones.length > 0 && <FormCard title="Milestones checked"><FieldGroup className="grid items-start md:grid-cols-2">
        {milestones.map((m, i) => <form.Field key={i} name={`milestones[${i}].state`}>{(f) => <SelectField b={bind(f)} label={m.title} hint={m.hint} none="Not checked" options={[{ value: "yes", label: "Reached" }, { value: "no", label: "Not reached" }]} />}</form.Field>)}
      </FieldGroup></FormCard>}
      <FormCard title="Observations" description="One per line. Concerns stand out in the report."><FieldGroup className="grid md:grid-cols-2">
        <form.Field name="notes">{(f) => <TextareaField b={bind(f)} label="Notes" rows={4} />}</form.Field>
        <form.Field name="concerns">{(f) => <TextareaField b={bind(f)} label="Concerns" rows={4} />}</form.Field>
      </FieldGroup></FormCard>
      <FormCard title="Evidence" description="At least one file."><FieldGroup>
        {evidence.length > 0 && <form.Field name="remove">{(f) => <ul className="flex flex-col divide-y rounded-lg border">{evidence.map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
          <a className="font-medium text-primary underline underline-offset-4" href={`/files/${x.id}`} target="_blank" rel="noreferrer">{x.filename}</a>
          <CheckField className="w-auto" label="Remove when saved" b={{ name: `remove-${x.id}`, value: f.state.value.includes(x.id), onBlur: f.handleBlur, onChange: (on) => f.handleChange(on ? [...f.state.value, x.id] : f.state.value.filter((y) => y !== x.id)) }} /></li>)}</ul>}</form.Field>}
        <form.Field name="files">{(f) => <FilesField b={bind(f)} label="Add files" multiple hint="PDF, JPG, PNG or WebP. Up to 3.5 MB in total each time you save." />}</form.Field>
      </FieldGroup></FormCard>
      <FormError>{error}</FormError>
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending && intent === "submit"} disabled={pending}>{manager ? "Save and review" : "Submit for verification"}</SubmitButton>
        <SubmitButton type="button" variant="outline" pending={pending && intent === "draft"} disabled={pending} onClick={() => save("draft")}>Save draft</SubmitButton>
      </div>
    </form>
  );
}
