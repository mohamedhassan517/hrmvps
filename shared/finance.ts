import type { Transaction } from "./accounting";

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Today as YYYY-MM-DD in the local time zone (never use toISOString for dates). */
export const todayISO = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Adds months and clamps to the end of shorter months (31 Jan + 1 = 28/29 Feb). */
export function addMonthsISO(start: string, months: number): string {
  const [y, m, d] = start.split("-").map(Number);
  const first = new Date(y, m - 1 + months, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  first.setDate(Math.min(d, lastDay));
  return todayISO(first);
}

/**
 * Only approved entries count. Buying stock is not an expense yet:
 * the expense is recognised when the material is issued to a project.
 */
export const countsInProfit = (t: Transaction) =>
  t.approved && t.source !== "inventory_receipt";

export function totals(list: Transaction[]) {
  let revenue = 0;
  let expenses = 0;
  let salaries = 0;
  for (const t of list) {
    if (!countsInProfit(t)) continue;
    if (t.type === "revenue") revenue += t.amount;
    else {
      expenses += t.amount;
      if (t.type === "salaries") salaries += t.amount;
    }
  }
  return {
    revenue: round2(revenue),
    expenses: round2(expenses),
    salaries: round2(salaries),
    profit: round2(revenue - expenses),
  };
}
