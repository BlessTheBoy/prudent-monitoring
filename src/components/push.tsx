"use client";
import { useEffect, useState } from "react";
import { BellRingIcon } from "lucide-react";
import { toast } from "sonner";
import { savePush, stopPush } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const current = async () => (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
const save = (sub: PushSubscription) => { const { endpoint, keys } = sub.toJSON(); return savePush({ endpoint: endpoint!, keys: { p256dh: keys!.p256dh!, auth: keys!.auth! } }); };

/** After each sign-in, points a device that already allows notifications at the person now using it. */
export function PushSync() {
  useEffect(() => { if (supported() && Notification.permission === "granted") void current().then((sub) => sub && save(sub)).catch(() => {}); }, []);
  return null;
}

type State = "checking" | "off" | "on" | "blocked" | "iphone" | "none";
const says: Record<Exclude<State, "checking" | "none">, [string, string]> = {
  off: ["Get notified on this device", "Names and amounts are never shown."],
  on: ["Notifications are on", "This device only. Names and amounts are never shown."],
  blocked: ["Notifications are blocked", "Allow them for this site in your browser's settings."],
  iphone: ["Get notified on your iPhone", "Tap Share, then Add to Home Screen. Open the app from there."],
};
export function PushCard({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<State>("checking"), [busy, setBusy] = useState(false);
  useEffect(() => { void (async () => {
    // iPhones and iPads allow notifications only once the app is on the Home Screen.
    if (!supported()) return setState(/iPhone|iPad/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches ? "iphone" : "none");
    if (Notification.permission === "denied") return setState("blocked");
    setState((await current().catch(() => null)) ? "on" : "off");
  })(); }, []);
  if (state === "checking" || state === "none") return null;
  const turnOn = async () => {
    if ((await Notification.requestPermission()) !== "granted") return setState(Notification.permission === "denied" ? "blocked" : "off");
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    // On a poor connection the browser can wait on its push service for ever, so stop after 20 seconds.
    const sub = await Promise.race([
      navigator.serviceWorker.ready.then((r) => r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })),
      new Promise<never>((_, fail) => setTimeout(() => fail(new Error("Push service did not answer")), 20_000)),
    ]);
    const r = await save(sub);
    if (r?.error) { await sub.unsubscribe(); throw new Error(r.error); }
    setState("on"); toast.success("Notifications are on");
  };
  const turnOff = async () => {
    const sub = await current();
    if (sub) { await stopPush({ endpoint: sub.endpoint }); await sub.unsubscribe(); }
    setState("off"); toast.success("Notifications are off");
  };
  const run = async () => { setBusy(true); try { await (state === "on" ? turnOff() : turnOn()); } catch (e) { console.error(e); toast.error("That didn't work on this device. Check your connection and try again."); } finally { setBusy(false); } };
  const [title, detail] = says[state];
  return (
    <Card><CardContent className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"><BellRingIcon aria-hidden className="size-4" /></span>
        <div><h2 className="font-medium">{title}</h2><p className="text-muted-foreground">{detail}</p></div></div>
      {(state === "on" || state === "off") && <Button variant={state === "on" ? "outline" : "default"} disabled={busy} onClick={run}>{busy && <Spinner data-icon="inline-start" />}{state === "on" ? "Turn off" : "Turn on"}</Button>}
    </CardContent></Card>
  );
}
