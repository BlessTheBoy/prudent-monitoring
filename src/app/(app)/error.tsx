"use client";
import { Page } from "@/components/parts";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <Page title="This page didn't load" description="Nothing you saved has been lost. Try loading it again."><Button variant="outline" className="self-start" onClick={reset}>Try again</Button></Page>;
}
