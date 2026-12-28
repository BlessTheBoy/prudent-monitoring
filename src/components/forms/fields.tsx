"use client";
import { useId, useRef, useState } from "react";
import type { AnyFieldApi } from "@tanstack/react-form";
import { EyeIcon, EyeOffIcon, PaperclipIcon, XIcon } from "lucide-react";
import { useController, type Control, type FieldValues, type Path } from "react-hook-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { nairaShort } from "@/domain/format";
import { FILE_TYPES, toKobo } from "@/domain/schemas";
import { cn } from "@/lib/utils";

/** What a field needs to know about its form. Both form libraries are reduced to this, so every input below works with either. */
export type Binding<T = string> = { name: string; value: T; onChange: (v: T) => void; onBlur: () => void; error?: string; ref?: React.Ref<never> };

/** TanStack Form. Errors wait until the person has left the field or tried to submit. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function bind(f: AnyFieldApi): Binding<any> {
  const { errors, isBlurred, isTouched } = f.state.meta, first = errors[0] as { message?: string } | string | undefined;
  const show = isBlurred || (isTouched && f.form.state.submissionAttempts > 0);
  return { name: f.name, value: f.state.value, onChange: f.handleChange, onBlur: f.handleBlur, error: show ? (typeof first === "string" ? first : first?.message) : undefined };
}
/** React Hook Form. */
export function Bound<V extends FieldValues>({ control, name, children }: { control: Control<V>; name: Path<V>; children: (b: Binding) => React.ReactNode }) {
  const { field, fieldState } = useController({ control, name });
  return children({ ...field, value: field.value ?? "", error: fieldState.error?.message });
}

/** The parts of a binding that don't depend on the kind of value. */
type Meta = Omit<Binding, "value" | "onChange">;
type Common<T = string> = { b: Binding<T>; label: React.ReactNode; hint?: React.ReactNode; className?: string };
function useParts({ b, hint }: { b: Meta; hint?: React.ReactNode }) {
  const id = useId();
  const described = [hint && `${id}-hint`, b.error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return { id, control: { id, name: b.name, onBlur: b.onBlur, "aria-invalid": b.error ? true : undefined, "aria-describedby": described } };
}
function Shell({ id, b, label, hint, className, children }: { id: string; b: Meta; label: React.ReactNode; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <Field data-invalid={b.error ? true : undefined} className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
      {b.error && <FieldError id={`${id}-error`}>{b.error}</FieldError>}
    </Field>
  );
}

type InputProps = Pick<React.ComponentProps<"input">, "type" | "autoComplete" | "placeholder" | "max" | "inputMode">;
export function TextField({ b, label, hint, className, unit, ...input }: Common & InputProps & { unit?: string }) {
  const { id, control } = useParts({ b, hint }), props = { ...control, ...input, ref: b.ref, value: b.value, onChange: (e: React.ChangeEvent<HTMLInputElement>) => b.onChange(e.target.value) };
  return <Shell {...{ id, b, label, hint, className }}>
    {unit ? <InputGroup><InputGroupInput {...props} /><InputGroupAddon align="inline-end"><InputGroupText>{unit}</InputGroupText></InputGroupAddon></InputGroup> : <Input {...props} />}
  </Shell>;
}
export function TextareaField({ b, label, hint, className, rows = 3, placeholder }: Common & { rows?: number; placeholder?: string }) {
  const { id, control } = useParts({ b, hint });
  return <Shell {...{ id, b, label, hint, className }}><Textarea {...control} ref={b.ref} rows={rows} placeholder={placeholder} value={b.value} onChange={(e) => b.onChange(e.target.value)} /></Shell>;
}
/** Adds commas when you leave the field and reads the amount back, so a missing zero is easy to spot. */
export function MoneyField({ b, label, hint, className, placeholder }: Common & { placeholder?: string }) {
  const { id, control } = useParts({ b, hint }), kobo = toKobo(b.value);
  return <Shell {...{ id, b, label, hint, className }}>
    <InputGroup>
      <InputGroupAddon><InputGroupText>₦</InputGroupText></InputGroupAddon>
      <InputGroupInput {...control} ref={b.ref} className="figure" inputMode="decimal" autoComplete="off" placeholder={placeholder} value={b.value} onChange={(e) => b.onChange(e.target.value)}
        onBlur={() => { if (kobo) b.onChange((kobo / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })); b.onBlur(); }} />
      {kobo >= 100_000 && <InputGroupAddon align="inline-end"><InputGroupText className="figure">{nairaShort(kobo)}</InputGroupText></InputGroupAddon>}
    </InputGroup>
  </Shell>;
}
export function PasswordField({ b, label, hint, className, autoComplete }: Common & { autoComplete: string }) {
  const [shown, setShown] = useState(false), { id, control } = useParts({ b, hint });
  return <Shell {...{ id, b, label, hint, className }}>
    <InputGroup>
      <InputGroupInput {...control} ref={b.ref} type={shown ? "text" : "password"} autoComplete={autoComplete} value={b.value} onChange={(e) => b.onChange(e.target.value)} />
      <InputGroupAddon align="inline-end"><InputGroupButton size="icon-sm" className="size-9 md:size-7" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? <EyeOffIcon /> : <EyeIcon />}</InputGroupButton></InputGroupAddon>
    </InputGroup>
  </Shell>;
}
export type Option = { value: string; label: string };
/** `none` adds a first choice that means "nothing chosen". The select itself can't hold an empty value, hence the stand-in. */
const NONE = "none";
export function SelectField({ b, label, hint, className, options, none, placeholder = "Choose" }: Common & { options: Option[]; none?: string; placeholder?: string }) {
  const { id, control: { name, onBlur, ...control } } = useParts({ b, hint });
  return <Shell {...{ id, b, label, hint, className }}>
    <Select name={name} value={b.value || (none ? NONE : "")} onValueChange={(v) => { if (v) b.onChange(v === NONE ? "" : v); }} onOpenChange={(open) => { if (!open) onBlur(); }}>
      <SelectTrigger {...control} ref={b.ref} className="w-full"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent position="popper"><SelectGroup>{none && <SelectItem value={NONE}>{none}</SelectItem>}{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectGroup></SelectContent>
    </Select>
  </Shell>;
}
export function CheckField({ b, label, className }: Common<boolean>) {
  const { id, control } = useParts({ b });
  return <div className={cn("flex flex-col gap-2", className)}>
    <Field orientation="horizontal" data-invalid={b.error ? true : undefined}><Checkbox {...control} checked={b.value} onCheckedChange={(v) => b.onChange(v === true)} /><FieldLabel htmlFor={id} className="font-normal">{label}</FieldLabel></Field>
    {b.error && <FieldError id={`${id}-error`}>{b.error}</FieldError>}
  </div>;
}
const size = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export function FilesField({ b, label, hint, className, multiple }: Common<File[]> & { multiple?: boolean }) {
  const { id, control } = useParts({ b, hint }), input = useRef<HTMLInputElement>(null);
  return <Shell {...{ id, b, label, hint, className }}>
    <div className="flex flex-col items-start gap-2">
      <input {...control} ref={input} type="file" className="peer sr-only" multiple={multiple} accept={FILE_TYPES.join(",")} onChange={(e) => {
        const chosen = [...(e.target.files ?? [])];
        e.target.value = ""; // so the same file can be chosen again after it's removed
        if (chosen.length) b.onChange(multiple ? [...b.value, ...chosen] : chosen);
      }} />
      <Button type="button" variant="outline" tabIndex={-1} aria-hidden className="peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-aria-invalid:border-destructive" onClick={() => input.current?.click()}><PaperclipIcon data-icon="inline-start" />{multiple ? "Choose files" : b.value.length ? "Choose a different file" : "Choose a file"}</Button>
      {b.value.length > 0 && <ul className="flex w-full flex-col gap-2">{b.value.map((f, i) => <li key={i} className="flex items-center justify-between gap-3 rounded-lg border bg-muted/50 py-1 pr-1 pl-3 text-sm text-foreground"><span className="min-w-0 truncate">{f.name} <span className="text-muted-foreground">{size(f.size)}</span></span>
        <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${f.name}`} onClick={() => b.onChange(b.value.filter((_, x) => x !== i))}><XIcon /></Button></li>)}</ul>}
    </div>
  </Shell>;
}

export const FormError = ({ children }: { children?: string }) => children ? <Alert variant="destructive"><AlertDescription>{children}</AlertDescription></Alert> : null;
export const SubmitButton = ({ pending, children, ...props }: React.ComponentProps<typeof Button> & { pending: boolean }) => <Button type="submit" disabled={pending} {...props}>{pending && <Spinner data-icon="inline-start" />}{children}</Button>;
/** Sends the keyboard to the first field that needs fixing. */
export { submitNow } from "./submit-now";
export const focusFirstError = (form: HTMLFormElement | null) => requestAnimationFrame(() => form?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
