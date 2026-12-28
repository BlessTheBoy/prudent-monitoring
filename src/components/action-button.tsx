"use client";
import { useEffect } from "react";
import { toast } from "sonner";
import type { Result } from "@/app/actions";
import { useSend } from "@/components/forms/use-send";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

type Props = Omit<React.ComponentProps<typeof Button>, "action" | "onClick"> & {
  /** A server action with its input already filled in. */
  action: () => Promise<Result>;
  /** Said briefly once it has worked. */
  done?: string;
  /** Shown while a slow action runs. */
  busy?: string;
  /** For steps that can't be taken back: says what will happen, and waits for a second click. */
  confirm?: { title: string; body: string; button: string };
};
/** A button that does one thing on the server, with no form to fill in. */
export function ActionButton({ action, done, busy, confirm, children, ...button }: Props) {
  const { error, pending, send } = useSend(), run = () => send(action, done);
  useEffect(() => { if (error) toast.error(error, { duration: 10_000 }); }, [error]);
  const face = <>{pending && <Spinner data-icon="inline-start" />}{pending && busy ? busy : children}</>;
  if (!confirm) return <Button disabled={pending} {...button} onClick={run}>{face}</Button>;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild><Button disabled={pending} {...button}>{face}</Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{confirm.title}</AlertDialogTitle><AlertDialogDescription>{confirm.body}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={run}>{confirm.button}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
