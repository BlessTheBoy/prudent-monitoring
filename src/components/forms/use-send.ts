"use client";
import { useCallback, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import type { Result } from "@/app/actions";

const isRedirect = (e: unknown) => !!e && typeof e === "object" && "digest" in e && String(e.digest).startsWith("NEXT_REDIRECT");

/** Runs a server action, confirms it with a toast, and hands back anything that went wrong. */
export function useSend() {
  const [error, setError] = useState<string>(), [pending, start] = useTransition();
  const send = useCallback((work: () => Promise<Result>, done?: string, after?: () => void) => {
    setError(undefined);
    start(async () => {
      try {
        const r = await work();
        if (r?.error) return setError(r.error);
        if (done) toast.success(done);
        after?.();
      } catch (e) {
        if (isRedirect(e) && done) toast.success(done);
        if (e && typeof e === "object" && "digest" in e) throw e; // Next.js finishes the redirect
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }, []);
  return { error, pending, send };
}

/** Warns before the tab is closed or reloaded with unsaved typing. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);
}
