import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms/short-forms";
import { currentActor } from "@/server/session";

export const metadata = { title: "Sign in" };
export default async function Login() {
  if (await currentActor()) redirect("/");
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="flex flex-col justify-between gap-10 bg-primary p-6 text-primary-foreground md:p-10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <p className="flex items-center gap-3 font-semibold" style={{ fontStretch: "112%" }}><img src="/icon.svg" alt="" className="size-9 rounded-lg ring-1 ring-white/25" />Prudent Monitoring</p>
        <div className="max-w-md"><p className="text-2xl font-semibold text-balance lg:text-4xl" style={{ fontStretch: "112%" }}>See what has been checked, what it means and what is still owed.</p>
          {/* A sample reading on the ruler the app uses everywhere. */}
          <div className="mt-10 hidden lg:block" aria-hidden><div className="flex justify-between text-sm"><span>Sesame bought</span><span className="figure"><b className="font-semibold">80 tonnes</b> of 100 tonnes</span></div><div className="relative mt-2 h-4 overflow-hidden rounded-sm border border-white/30"><div className="h-full w-4/5 bg-white" /><div className="absolute inset-0" style={{ background: "linear-gradient(90deg, transparent calc(100% - 1px), rgb(14 40 89 / .35) 0) 0 0 / 10% 100%" }} /></div></div></div>
        <p className="hidden text-sm text-white/75 lg:block">Fictional businesses and people, built for a technical assessment.</p>
      </section>
      <section className="grid place-items-center p-6 max-lg:place-items-start max-lg:pt-10"><div className="mx-auto w-full max-w-sm"><h1 className="text-2xl font-semibold">Sign in</h1><p className="mt-1.5 mb-6 text-muted-foreground">Use the login Prudent gave you.</p><LoginForm /></div></section>
    </main>
  );
}
