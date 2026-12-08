import type { Metadata } from "next";
import AttendanceAdmin from "@/components/attendance-admin";

export const metadata: Metadata = { title: "Attendance | Leave Management" };
export default function AdminAttendancePage() { return <AttendanceAdmin />; }
