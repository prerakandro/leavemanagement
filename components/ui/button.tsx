import { ButtonHTMLAttributes, ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost"; loading?: boolean; children: ReactNode };
export function Button({ variant = "primary", loading = false, children, className = "", disabled, ...props }: ButtonProps) {
  const variants = { primary: "bg-indigo-600 text-white hover:bg-indigo-700 focus-visible:ring-indigo-600", secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-indigo-600", danger: "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600", ghost: "text-slate-600 hover:bg-slate-100 focus-visible:ring-indigo-600" };
  return <button disabled={disabled || loading} className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${variants[variant]} ${className}`} {...props}>{loading && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}{children}</button>;
}
