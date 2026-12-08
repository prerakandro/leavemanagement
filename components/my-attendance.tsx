"use client";
import { useState } from "react";
import AttendanceWidget from "./attendance-widget";
import AttendanceHistory from "./attendance-history";

/** The signed-in employee's own attendance: today's check-in/out and their history. */
export default function MyAttendance() {
  const [refreshKey, setRefreshKey] = useState(0);
  return <div className="space-y-6">
    <div><h1 className="text-2xl font-bold text-slate-900">My attendance</h1><p className="mt-1 text-sm text-slate-500">Check in and out each working day and review your attendance history.</p></div>
    <AttendanceWidget onChange={() => setRefreshKey((value) => value + 1)} />
    <div><h2 className="mb-3 font-semibold text-slate-900">Attendance history</h2><AttendanceHistory refreshKey={refreshKey} /></div>
  </div>;
}
