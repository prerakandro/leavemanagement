import type { Metadata } from "next";
import HolidayCalendar from "@/components/holiday-calendar";

export const metadata: Metadata = { title: "Holidays | Leave Management" };
export default function HolidaysPage() { return <HolidayCalendar canEdit={false} />; }
