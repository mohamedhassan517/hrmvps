import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className }: {
  title?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={cn("rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5", className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

const variants = {
  primary: "bg-indigo-600 text-white hover:bg-indigo-700",
  secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
  danger: "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50",
};

export function Button({ variant = "primary", small, className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof variants; small?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        small ? "px-3 py-1 text-xs" : "px-4 py-2 text-sm",
        variants[variant],
        className,
      )}
      {...props}
    />
  );
}

const control = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}
export const Input = (props: React.InputHTMLAttributes<HTMLInputElement>) => (
  <input {...props} className={cn(control, props.className)} />
);
export const Select = (props: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...props} className={cn(control, props.className)} />
);

const tones = {
  green: "bg-emerald-50 text-emerald-700",
  red: "bg-rose-50 text-rose-700",
  amber: "bg-amber-50 text-amber-800",
  blue: "bg-indigo-50 text-indigo-700",
  gray: "bg-slate-100 text-slate-600",
};
export const Badge = ({ tone = "gray", children }: { tone?: keyof typeof tones; children: React.ReactNode }) => (
  <span className={cn("inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>
);

export function Stat({ label, value, hint, tone = "gray" }: { label: string; value: string; hint?: string; tone?: keyof typeof tones }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-2 text-2xl font-bold text-slate-900">{value}</div>
      {hint && <div className="mt-2"><Badge tone={tone}>{hint}</Badge></div>}
    </div>
  );
}

export function Table({ headers, rows, empty = "لا توجد بيانات بعد" }: {
  headers: string[]; rows: { key: string; cells: React.ReactNode[] }[]; empty?: string;
}) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-sm">
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>{headers.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-t border-slate-100 hover:bg-slate-50/60">
              {row.cells.map((cell, i) => <td key={i} className="px-3 py-2.5">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A form that blocks double submission and reports the result. */
export function Form({ onSubmit, success, submit, children, className }: {
  onSubmit: () => Promise<unknown>; success: string; submit: string; children: React.ReactNode; className?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={cn("grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4", className)}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await run(onSubmit, success);
        setBusy(false);
      }}
    >
      {children}
      <Button type="submit" disabled={busy}>{busy ? "جاري الحفظ..." : submit}</Button>
    </form>
  );
}

export async function run(action: () => Promise<unknown>, success: string) {
  try {
    await action();
    toast.success(success);
    return true;
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "تعذر تنفيذ العملية");
    return false;
  }
}

/** A button that asks before doing something that cannot be undone. */
export function ConfirmButton({ question, success, action, children, variant = "danger" }: {
  question: string; success: string; action: () => Promise<unknown>; children: React.ReactNode; variant?: keyof typeof variants;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      small
      variant={variant}
      disabled={busy}
      onClick={async () => {
        if (!window.confirm(question)) return;
        setBusy(true);
        await run(action, success);
        setBusy(false);
      }}
    >
      {children}
    </Button>
  );
}
