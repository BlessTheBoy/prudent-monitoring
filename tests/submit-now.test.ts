import { FieldApi, FormApi, revalidateLogic } from "@tanstack/react-form";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { submitNow } from "@/components/forms/submit-now";

/** A form where the reference was left (and checked) while the file was still missing. The file is then added. */
function fixedAfterBlur() {
  const onSubmit = vi.fn();
  const form = new FormApi({
    defaultValues: { reference: "", files: [] as string[] }, validationLogic: revalidateLogic({ mode: "blur", modeAfterSubmission: "change" }),
    validators: { onDynamic: z.object({ reference: z.string().min(2), files: z.array(z.string()).min(1) }) }, onSubmit,
  });
  form.mount();
  const reference = new FieldApi({ form, name: "reference" }), files = new FieldApi({ form, name: "files" });
  reference.mount(); files.mount();
  reference.handleChange("FIN-1"); reference.handleBlur(); files.handleChange(["receipt.pdf"]);
  return { form, files, onSubmit };
}
it("sends the form on the first press once every mistake is fixed", async () => {
  const { form, onSubmit } = fixedAfterBlur();
  await submitNow(form);
  expect(onSubmit).toHaveBeenCalledOnce();
});
it("still refuses a form that is wrong", async () => {
  const { form, files, onSubmit } = fixedAfterBlur();
  files.handleChange([]);
  await submitNow(form);
  expect(onSubmit).not.toHaveBeenCalled();
  expect(files.state.meta.errors).toHaveLength(1);
});
