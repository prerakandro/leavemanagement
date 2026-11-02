import { HTMLAttributes, ReactNode } from "react";

export function Table({ className = "", ...props }: HTMLAttributes<HTMLTableElement>) { return <table className={`w-full text-left ${className}`} {...props} />; }
export function TableHeader({ className = "", ...props }: HTMLAttributes<HTMLTableSectionElement>) { return <thead className={`bg-slate-50 text-xs uppercase tracking-wide text-slate-500 ${className}`} {...props} />; }
export function TableBody({ className = "", ...props }: HTMLAttributes<HTMLTableSectionElement>) { return <tbody className={`divide-y divide-slate-100 ${className}`} {...props} />; }
export function TableRow({ className = "", ...props }: HTMLAttributes<HTMLTableRowElement>) { return <tr className={className} {...props} />; }
export function TableHead({ className = "", ...props }: HTMLAttributes<HTMLTableCellElement>) { return <th className={`px-5 py-3 ${className}`} {...props} />; }
export function TableCell({ className = "", ...props }: HTMLAttributes<HTMLTableCellElement>) { return <td className={`px-5 py-4 ${className}`} {...props} />; }
