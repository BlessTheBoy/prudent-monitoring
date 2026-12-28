import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Prudent Monitoring", template: "%s · Prudent Monitoring" }, description: "Independent monitoring of financed commercial activity.", robots: { index: false } };
export const viewport: Viewport = { themeColor: "#0e2859" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
