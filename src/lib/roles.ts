import type { Role } from "@/server/core";

export const roleName: Record<Role, string> = { agent: "Prudent agent", manager: "Prudent manager", investor: "Investor", investee: "Investee" };
/** The home page has one name for each role, used in the menu, the breadcrumb and the page title. */
export const homeName: Record<Role, string> = { agent: "Work", manager: "Work", investor: "Your investments", investee: "Your funding" };
