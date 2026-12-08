import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const appFont = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-app", display: "swap" });
export const metadata: Metadata = { title: "Leave Management System", description: "Employee leave management" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className={`${appFont.variable} font-sans`}><Toaster richColors position="top-right" />{children}</body></html>;
}
