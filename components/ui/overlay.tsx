"use client";
import { ReactNode, useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

function useEscape(onClose: () => void) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);
}

const noopSubscribe = () => () => {};
/**
 * Renders overlays at the end of <body>. Page wrappers use transform-based entry
 * animations, which would otherwise make them the containing block for `position: fixed`
 * and clip dialogs/drawers to the page area instead of the viewport.
 */
function Portal({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  return mounted ? createPortal(children, document.body) : null;
}

/** Centered dialog matching the existing modal styling. */
export function Modal({ title, description, onClose, children, size = "md" }: { title: string; description?: string; onClose: () => void; children: ReactNode; size?: "md" | "lg" }) {
  useEscape(onClose);
  return <Portal>
    <button aria-label="Close dialog" onClick={onClose} className="fixed inset-0 z-[60] animate-fade-in bg-slate-950/50" />
    <div role="dialog" aria-modal="true" aria-label={title} className={`fixed left-1/2 top-1/2 z-[70] max-h-[90vh] w-[calc(100%-2rem)] ${size === "lg" ? "max-w-2xl" : "max-w-lg"} -translate-x-1/2 -translate-y-1/2 animate-scale-in overflow-y-auto rounded-xl bg-white p-5 shadow-2xl sm:p-6`}>
      <div className="flex items-start justify-between gap-4">
        <div><h2 className="text-lg font-bold text-slate-900">{title}</h2>{description && <p className="mt-1 text-sm text-slate-500">{description}</p>}</div>
        <button aria-label="Close dialog" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
      </div>
      {children}
    </div>
  </Portal>;
}

/** Right-hand side panel matching the leave-request detail drawer. */
export function Drawer({ eyebrow, title, onClose, children, footer }: { eyebrow?: string; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEscape(onClose);
  return <Portal>
    <button aria-label="Close panel" onClick={onClose} className="fixed inset-0 z-40 animate-fade-in bg-slate-950/40" />
    <aside role="dialog" aria-modal="true" aria-label={title} className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md animate-slide-in-right flex-col bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div className="min-w-0">{eyebrow && <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">{eyebrow}</p>}<h2 className="mt-1 truncate font-bold text-slate-900">{title}</h2></div>
        <button aria-label="Close panel" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-5">{children}</div>
      {footer && <div className="flex gap-3 border-t border-slate-100 p-5">{footer}</div>}
    </aside>
  </Portal>;
}

export function FormAlert({ message }: { message?: string }) {
  return message ? <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p> : null;
}
