import { HTMLAttributes, ReactNode } from "react";

export function Dialog({ open, onOpenChange, children }: { open?: boolean; onOpenChange?: (open: boolean) => void; children: ReactNode }) {
  return <div data-open={open} onClick={() => onOpenChange?.(false)}>{children}</div>;
}
export function DialogContent({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-200 bg-white p-5 shadow-lg ${className}`}>{children}</div>;
}
