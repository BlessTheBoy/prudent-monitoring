import { cookies } from "next/headers";
import { after } from "next/server";
import { AppShell } from "@/components/app-shell";
import { PushSync } from "@/components/push";
import { getDb } from "@/db";
import { homeName, roleName } from "@/lib/roles";
import { isStaff } from "@/server/core";
import { refreshIfDue } from "@/server/prices";
import { sendPushes } from "@/server/push";
import { unreadCount } from "@/server/queries";
import { requireActor } from "@/server/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const a = await requireActor(), db = await getDb(), unread = await unreadCount(db, a);
  after(() => refreshIfDue(db).then(() => sendPushes(db)).catch((e) => console.error("Price refresh failed", e)));
  const open = (await cookies()).get("sidebar_state")?.value !== "false";
  return <AppShell person={{ name: a.name, role: roleName[a.role], staff: isStaff(a), home: homeName[a.role] }} unread={unread} open={open}><PushSync />{children}</AppShell>;
}
