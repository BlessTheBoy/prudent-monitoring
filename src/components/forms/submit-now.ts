type Submits = { validate: (cause: "submit") => unknown; handleSubmit: () => Promise<void> };
/**
 * Checks the whole form again, then submits it. TanStack Form 1.33 stops at errors saved when a field was last left,
 * even if they have been fixed since, so without this the first press of the button can do nothing and say nothing.
 */
export async function submitNow(form: Submits) { await form.validate("submit"); await form.handleSubmit(); }
