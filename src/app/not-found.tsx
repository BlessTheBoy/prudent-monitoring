import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader } from "@/components/ui/empty";

export default function NotFound() {
  return <main className="grid min-h-dvh place-items-center p-6"><Empty><EmptyHeader><h1 className="text-xl font-semibold">Page not found</h1><EmptyDescription>It may have moved, or your account may not have access to it.</EmptyDescription></EmptyHeader><EmptyContent><Button asChild><Link href="/">Go to your deals</Link></Button></EmptyContent></Empty></main>;
}
