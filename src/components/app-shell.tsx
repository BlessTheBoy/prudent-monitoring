"use client";
import { createContext, use } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { BellIcon, BriefcaseIcon, Building2Icon, ChevronLeftIcon, HistoryIcon, LogOutIcon } from "lucide-react";
import { logout } from "@/app/actions";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

/** A quiet bar along the bottom of a link while its page loads. It takes no space, so nothing shifts. */
export function Pending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden className={`link-pending ${pending ? "is-pending" : ""}`} />;
}

const Unread = createContext(0);
type Person = { name: string; role: string; staff: boolean; home: string };
export function AppShell({ person, unread, open, children }: { person: Person; unread: number; open: boolean; children: React.ReactNode }) {
  return (
    <Unread value={unread}>
      <TooltipProvider>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-primary">Skip to main content</a>
        <SidebarProvider defaultOpen={open}>
          <SideMenu person={person} />
          <SidebarInset className="min-w-0">{children}</SidebarInset>
        </SidebarProvider>
        <Toaster position="bottom-center" />
      </TooltipProvider>
    </Unread>
  );
}

function SideMenu({ person }: { person: Person }) {
  const path = usePathname(), unread = use(Unread), { setOpenMobile } = useSidebar(), close = () => setOpenMobile(false);
  const links = [
    { href: "/", also: "/deals", label: person.home, icon: BriefcaseIcon },
    ...(person.staff ? [{ href: "/organisations", label: "Profiles", icon: Building2Icon }, { href: "/activity", label: "Activity", icon: HistoryIcon }] : []),
    { href: "/alerts", label: "Notifications", icon: BellIcon, count: unread },
  ] as { href: string; also?: string; label: string; icon: typeof BellIcon; count?: number }[];
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader><SidebarMenu><SidebarMenuItem>
        <SidebarMenuButton asChild size="lg" tooltip="Prudent Monitoring"><Link href="/" onClick={close}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" className="size-8 rounded-lg ring-1 ring-sidebar-border" />
          <span className="font-semibold" style={{ fontStretch: "112%" }}>Prudent Monitoring</span></Link></SidebarMenuButton>
      </SidebarMenuItem></SidebarMenu></SidebarHeader>
      <SidebarContent><SidebarGroup><SidebarGroupContent><nav aria-label="Main"><SidebarMenu>{links.map((l) => {
        const here = path === l.href || (l.href !== "/" && path.startsWith(l.href)) || (!!l.also && path.startsWith(l.also));
        return <SidebarMenuItem key={l.href}>
          <SidebarMenuButton asChild isActive={here} tooltip={l.label}><Link href={l.href} aria-current={here ? "page" : undefined} onClick={close}><l.icon /><span>{l.label}</span><Pending /></Link></SidebarMenuButton>
          {!!l.count && <SidebarMenuBadge className="figure top-3! md:top-2!">{l.count}<span className="sr-only"> unread</span></SidebarMenuBadge>}
        </SidebarMenuItem>;
      })}</SidebarMenu></nav></SidebarGroupContent></SidebarGroup></SidebarContent>
      <SidebarFooter><SidebarMenu>
        <SidebarMenuItem className="flex items-center gap-2 p-2 group-data-[collapsible=icon]:p-0"><Avatar><AvatarFallback className="bg-sidebar-accent text-sidebar-accent-foreground">{person.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</AvatarFallback></Avatar>
          <p className="min-w-0 text-sm leading-tight group-data-[collapsible=icon]:hidden"><span className="block truncate font-medium text-sidebar-accent-foreground">{person.name}</span><span className="block truncate text-xs">{person.role}</span></p></SidebarMenuItem>
        <SidebarMenuItem><form action={logout}><SidebarMenuButton type="submit" tooltip="Sign out"><LogOutIcon /><span>Sign out</span></SidebarMenuButton></form></SidebarMenuItem>
      </SidebarMenu></SidebarFooter>
    </Sidebar>
  );
}

export type Crumb = { href: string; label: string };
/** The bar along the top: open the menu, see where you are, reach your notifications. */
export function TopBar({ crumbs, here }: { crumbs: Crumb[]; here: string }) {
  const unread = use(Unread), { state } = useSidebar();
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3 md:px-6">
      <SidebarTrigger className="size-11 md:-ml-2 md:size-9" />
      <Separator orientation="vertical" className="mr-1 data-vertical:h-4 data-vertical:self-center" />
      <Breadcrumb className="min-w-0 flex-1"><BreadcrumbList className="flex-nowrap">
        {crumbs.map((c, i) => <span key={c.href} className={`contents ${i < crumbs.length - 1 ? "max-sm:hidden" : ""}`}><BreadcrumbItem className="min-w-0"><ChevronLeftIcon aria-hidden className="size-4 shrink-0 sm:hidden" /><BreadcrumbLink asChild><Link href={c.href} className="relative truncate py-3 md:py-1">{c.label}<Pending /></Link></BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator className="max-sm:hidden" /></span>)}
        {/* On a phone the page title sits right below, so the way back gets the room. */}
        <BreadcrumbItem className={`min-w-0 ${crumbs.length ? "max-sm:hidden" : ""}`}><BreadcrumbPage className="truncate">{here}</BreadcrumbPage></BreadcrumbItem>
      </BreadcrumbList></Breadcrumb>
      {/* The open side menu already shows the count, so the bell is for phones and the folded menu. */}
      <Button asChild variant="ghost" size="icon" className={`relative ${state === "expanded" ? "md:hidden" : ""}`}><Link href="/alerts" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}><BellIcon />{unread > 0 && <span className="figure absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground md:top-0 md:right-0">{unread}</span>}</Link></Button>
    </header>
  );
}
