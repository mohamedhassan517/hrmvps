import { round2 } from "./finance";

export interface Employee {
  id: string;
  name: string;
  phone: string;
  jobTitle: string;
  department: string;
  hireDate: string;
  baseSalary: number;
  allowances: number;
  annualLeave: number;
  active: boolean;
}

export interface EmployeeSummary extends Employee {
  leaveLeft: number;
  openAdvance: number;
}

export type AttendanceStatus = "present" | "late" | "half" | "absent";
export type LeaveType = "annual" | "sick" | "unpaid";

export interface Leave {
  id: string;
  employeeId: string;
  employeeName: string;
  type: LeaveType;
  from: string;
  to: string;
  days: number;
  note: string;
}

export interface Advance {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  amount: number;
  repaid: number;
  note: string;
}

export interface Payslip {
  id: string;
  month: string;
  employeeId: string;
  employeeName: string;
  baseSalary: number;
  allowances: number;
  absentDays: number;
  absenceDeduction: number;
  bonus: number;
  deduction: number;
  advanceDeduction: number;
  net: number;
  paidAt: string | null;
}

/** Every date from `from` to `to`, both included. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/**
 * A month counts as 30 days. `earned` is the salary expense; an advance is money
 * already paid, so it lowers what is handed over (`net`) but not the expense.
 */
export function payAmounts(p: {
  baseSalary: number; allowances: number; absentDays: number;
  bonus: number; deduction: number; advanceDeduction: number;
}) {
  const monthly = p.baseSalary + p.allowances;
  const absenceDeduction = round2((monthly / 30) * Math.min(p.absentDays, 30));
  const earned = round2(Math.max(0, monthly - absenceDeduction + p.bonus - p.deduction));
  const advanceDeduction = round2(Math.min(p.advanceDeduction, earned));
  return { absenceDeduction, earned, advanceDeduction, net: round2(earned - advanceDeduction) };
}
