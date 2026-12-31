import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import type { Advance, AttendanceStatus, Employee, EmployeeSummary, Leave, Payslip } from "@shared/hr";
import { datesBetween, payAmounts } from "@shared/hr";
import { round2, todayISO } from "@shared/finance";
import { requireRole } from "../lib/auth";
import { getDb, type Executor } from "../lib/db";
import { amountOrZero, date, HttpError, longText, money, parse, text } from "../lib/http";
import { addTransaction } from "../lib/records";

const n = (v: unknown) => Number(v ?? 0);
const day = (v: unknown) => String(v ?? "").slice(0, 10);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const lastDayOf = (m: string) => `${m}-${String(new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate()).padStart(2, "0")}`;

const toEmployee = (r: any): Employee => ({
  id: r.id, name: r.name, phone: r.phone, jobTitle: r.job_title, department: r.department, hireDate: day(r.hire_date),
  baseSalary: n(r.base_salary), allowances: n(r.allowances), annualLeave: n(r.annual_leave), active: Boolean(n(r.active)),
});

const employeeBody = z.object({
  name: text,
  phone: longText.max(50).default(""),
  jobTitle: longText.max(191).default(""),
  department: longText.max(191).default(""),
  hireDate: date,
  baseSalary: money,
  allowances: amountOrZero.default(0),
  annualLeave: z.coerce.number().int().min(0).max(365).default(21),
  active: z.boolean().default(true),
});

async function findEmployee(t: Executor, id: string, lock = false) {
  const row = await t.get(`SELECT * FROM employees WHERE id = ?${lock ? t.forUpdate : ""}`, [id]);
  if (!row) throw new HttpError(404, "الموظف غير موجود");
  return row;
}

/** Annual leave days already used in one calendar year. */
const usedLeave = (leaves: any[], employeeId: string, year: string) =>
  leaves
    .filter((l) => l.employee_id === employeeId && l.type === "annual")
    .reduce((a, l) => a + datesBetween(day(l.from_date), day(l.to_date)).filter((d) => d.startsWith(year)).length, 0);

const openAdvance = (advances: any[], employeeId: string) =>
  round2(advances.filter((a) => a.employee_id === employeeId).reduce((s, a) => s + n(a.amount) - n(a.repaid), 0));

/** Days without pay in a month: absences, half days and unpaid leave. A date counts once. */
async function absentDays(t: Executor, employee: any, m: string) {
  const days = new Map<string, number>();
  const marks = await t.all("SELECT * FROM attendance WHERE employee_id = ? AND date >= ? AND date <= ?",
    [employee.id, `${m}-01`, lastDayOf(m)]);
  for (const a of marks) days.set(day(a.date), a.status === "absent" ? 1 : a.status === "half" ? 0.5 : 0);
  const leaves = await t.all("SELECT * FROM leaves WHERE employee_id = ? AND type = 'unpaid'", [employee.id]);
  for (const l of leaves) {
    for (const d of datesBetween(day(l.from_date), day(l.to_date))) if (d.startsWith(m)) days.set(d, 1);
  }
  // Days before the hire date are not worked either.
  const hired = day(employee.hire_date);
  for (const d of datesBetween(`${m}-01`, lastDayOf(m))) if (d < hired) days.set(d, 1);
  return [...days.values()].reduce((a, b) => a + b, 0);
}

function toPayslip(r: any): Payslip {
  const values = {
    baseSalary: n(r.base_salary), allowances: n(r.allowances), absentDays: n(r.absent_days),
    bonus: n(r.bonus), deduction: n(r.deduction), advanceDeduction: n(r.advance_deduction),
  };
  const { absenceDeduction, advanceDeduction, net } = payAmounts(values);
  return {
    id: r.id, month: r.month, employeeId: r.employee_id, employeeName: r.employee_name, ...values,
    absenceDeduction, advanceDeduction, net, paidAt: r.paid_at ? day(r.paid_at) : null,
  };
}

/** Undoes a salary payment when its accounting entry is deleted. */
export async function unpayPayslip(t: Executor, id: string) {
  const row = await t.get("SELECT * FROM payroll WHERE id = ?", [id]);
  if (!row) return;
  for (const [advanceId, amount] of JSON.parse(row.advance_alloc || "[]")) {
    await t.run("UPDATE advances SET repaid = repaid - ? WHERE id = ?", [amount, advanceId]);
  }
  await t.run("UPDATE payroll SET paid_at = NULL, advance_alloc = NULL WHERE id = ?", [id]);
}

export function hrRouter() {
  const router = Router();
  router.use(requireRole("manager", "accountant"));

  router.get("/employees", async (_req, res) => {
    const db = await getDb();
    const employees = await db.all("SELECT * FROM employees ORDER BY active DESC, name");
    const leaves = await db.all("SELECT * FROM leaves");
    const advances = await db.all("SELECT * FROM advances");
    const year = todayISO().slice(0, 4);
    res.json(employees.map((e): EmployeeSummary => ({
      ...toEmployee(e),
      leaveLeft: n(e.annual_leave) - usedLeave(leaves, e.id, year),
      openAdvance: openAdvance(advances, e.id),
    })));
  });

  const saveEmployee = (b: z.output<typeof employeeBody>) =>
    [b.name, b.phone, b.jobTitle, b.department, b.hireDate, b.baseSalary, b.allowances, b.annualLeave, b.active ? 1 : 0];

  router.post("/employees", async (req, res) => {
    const body = parse(employeeBody, req.body);
    const db = await getDb();
    const id = crypto.randomUUID();
    await db.run(
      `INSERT INTO employees (name, phone, job_title, department, hire_date, base_salary, allowances, annual_leave, active, id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...saveEmployee(body), id]);
    res.status(201).json(toEmployee(await findEmployee(db, id)));
  });

  router.put("/employees/:id", async (req, res) => {
    const body = parse(employeeBody, req.body);
    const db = await getDb();
    const id = String(req.params.id);
    await findEmployee(db, id);
    await db.run(
      `UPDATE employees SET name = ?, phone = ?, job_title = ?, department = ?, hire_date = ?, base_salary = ?,
       allowances = ?, annual_leave = ?, active = ? WHERE id = ?`, [...saveEmployee(body), id]);
    res.json(toEmployee(await findEmployee(db, id)));
  });

  router.delete("/employees/:id", requireRole("manager"), async (req, res) => {
    const db = await getDb();
    const id = String(req.params.id);
    await db.tx(async (t) => {
      await findEmployee(t, id, true);
      const history = await t.get(
        `SELECT 1 AS x FROM payroll WHERE employee_id = ? AND paid_at IS NOT NULL
         UNION SELECT 1 AS x FROM advances WHERE employee_id = ?`, [id, id]);
      if (history) throw new HttpError(409, "للموظف رواتب أو سلف مسجلة، اجعله غير نشط بدلاً من حذفه");
      for (const name of ["attendance", "leaves", "payroll"]) await t.run(`DELETE FROM ${name} WHERE employee_id = ?`, [id]);
      await t.run("DELETE FROM employees WHERE id = ?", [id]);
    });
    res.status(204).end();
  });

  router.get("/attendance", async (req, res) => {
    const when = parse(date, req.query.date);
    const db = await getDb();
    const rows = await db.all("SELECT * FROM attendance WHERE date = ?", [when]);
    res.json(Object.fromEntries(rows.map((r) => [r.employee_id, r.status as AttendanceStatus])));
  });

  router.put("/attendance", async (req, res) => {
    const body = parse(z.object({
      date,
      records: z.array(z.object({ employeeId: text, status: z.enum(["present", "late", "half", "absent"]) })).max(1000),
    }), req.body);
    const db = await getDb();
    await db.tx(async (t) => {
      for (const r of body.records) {
        await findEmployee(t, r.employeeId);
        await t.run("DELETE FROM attendance WHERE employee_id = ? AND date = ?", [r.employeeId, body.date]);
        await t.run("INSERT INTO attendance (employee_id, date, status) VALUES (?, ?, ?)", [r.employeeId, body.date, r.status]);
      }
    });
    res.json({ ok: true });
  });

  router.get("/leaves", async (_req, res) => {
    const db = await getDb();
    const rows = await db.all(
      "SELECT l.*, e.name AS employee_name FROM leaves l JOIN employees e ON e.id = l.employee_id ORDER BY l.from_date DESC");
    res.json(rows.map((r): Leave => ({
      id: r.id, employeeId: r.employee_id, employeeName: r.employee_name, type: r.type, from: day(r.from_date),
      to: day(r.to_date), days: datesBetween(day(r.from_date), day(r.to_date)).length, note: r.note ?? "",
    })));
  });

  router.post("/leaves", async (req, res) => {
    const body = parse(z.object({
      employeeId: text, type: z.enum(["annual", "sick", "unpaid"]), from: date, to: date, note: longText.default(""),
    }), req.body);
    if (body.to < body.from) throw new HttpError(400, "تاريخ النهاية قبل البداية");
    if (datesBetween(body.from, body.to).length > 366) throw new HttpError(400, "الإجازة أطول من سنة");
    const db = await getDb();
    await db.tx(async (t) => {
      const employee = await findEmployee(t, body.employeeId, true);
      if (await t.get("SELECT 1 AS x FROM leaves WHERE employee_id = ? AND from_date <= ? AND to_date >= ? LIMIT 1",
        [employee.id, body.to, body.from])) {
        throw new HttpError(409, "توجد إجازة مسجلة في نفس الأيام");
      }
      if (body.type === "annual") {
        const leaves = await t.all("SELECT * FROM leaves WHERE employee_id = ?", [employee.id]);
        const asked = datesBetween(body.from, body.to);
        for (const year of new Set(asked.map((d) => d.slice(0, 4)))) {
          const left = n(employee.annual_leave) - usedLeave(leaves, employee.id, year);
          if (asked.filter((d) => d.startsWith(year)).length > left) {
            throw new HttpError(409, `رصيد الإجازة المتبقي لسنة ${year} هو ${left} يوم`);
          }
        }
      }
      await t.run("INSERT INTO leaves (id, employee_id, type, from_date, to_date, note) VALUES (?, ?, ?, ?, ?, ?)",
        [crypto.randomUUID(), employee.id, body.type, body.from, body.to, body.note]);
    });
    res.status(201).json({ ok: true });
  });

  router.delete("/leaves/:id", async (req, res) => {
    const db = await getDb();
    if (!(await db.run("DELETE FROM leaves WHERE id = ?", [String(req.params.id)]))) {
      throw new HttpError(404, "الإجازة غير موجودة");
    }
    res.status(204).end();
  });

  router.get("/advances", async (_req, res) => {
    const db = await getDb();
    const rows = await db.all(
      "SELECT a.*, e.name AS employee_name FROM advances a JOIN employees e ON e.id = a.employee_id ORDER BY a.date DESC");
    res.json(rows.map((r): Advance => ({
      id: r.id, employeeId: r.employee_id, employeeName: r.employee_name, date: day(r.date), amount: n(r.amount),
      repaid: n(r.repaid), note: r.note ?? "",
    })));
  });

  router.post("/advances", async (req, res) => {
    const body = parse(z.object({ employeeId: text, amount: money, date, note: longText.default("") }), req.body);
    const db = await getDb();
    await findEmployee(db, body.employeeId);
    await db.run("INSERT INTO advances (id, employee_id, date, amount, note) VALUES (?, ?, ?, ?, ?)",
      [crypto.randomUUID(), body.employeeId, body.date, body.amount, body.note]);
    res.status(201).json({ ok: true });
  });

  router.delete("/advances/:id", async (req, res) => {
    const db = await getDb();
    if (!(await db.run("DELETE FROM advances WHERE id = ? AND repaid = 0", [String(req.params.id)]))) {
      throw new HttpError(409, "لا يمكن حذف سلفة تم خصمها من الراتب");
    }
    res.status(204).end();
  });

  const listPayroll = async (t: Executor, m: string) =>
    (await t.all(
      `SELECT p.*, e.name AS employee_name FROM payroll p JOIN employees e ON e.id = p.employee_id
       WHERE p.month = ? ORDER BY e.name`, [m])).map(toPayslip);

  router.get("/payroll", async (req, res) => {
    res.json(await listPayroll(await getDb(), parse(month, req.query.month)));
  });

  // Prepares the month, and refreshes the rows that are not paid yet (bonus and deduction are kept).
  router.post("/payroll", async (req, res) => {
    const body = parse(z.object({ month }), req.body);
    const db = await getDb();
    await db.tx(async (t) => {
      const employees = await t.all("SELECT * FROM employees WHERE active = 1 AND hire_date <= ?", [lastDayOf(body.month)]);
      const advances = await t.all("SELECT * FROM advances");
      for (const e of employees) {
        const old = await t.get("SELECT * FROM payroll WHERE month = ? AND employee_id = ?", [body.month, e.id]);
        if (old?.paid_at) continue;
        const values = [n(e.base_salary), n(e.allowances), await absentDays(t, e, body.month), openAdvance(advances, e.id)];
        if (old) {
          await t.run("UPDATE payroll SET base_salary = ?, allowances = ?, absent_days = ?, advance_deduction = ? WHERE id = ?",
            [...values, old.id]);
        } else {
          await t.run(
            `INSERT INTO payroll (base_salary, allowances, absent_days, advance_deduction, id, month, employee_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)`, [...values, crypto.randomUUID(), body.month, e.id]);
        }
      }
    });
    res.json(await listPayroll(db, body.month));
  });

  router.put("/payroll/:id", async (req, res) => {
    const body = parse(z.object({ bonus: amountOrZero, deduction: amountOrZero, advanceDeduction: amountOrZero }), req.body);
    const db = await getDb();
    const changed = await db.run(
      "UPDATE payroll SET bonus = ?, deduction = ?, advance_deduction = ? WHERE id = ? AND paid_at IS NULL",
      [body.bonus, body.deduction, body.advanceDeduction, String(req.params.id)]);
    // MySQL reports 0 rows when nothing changed, so look before refusing.
    if (!changed && !(await db.get("SELECT 1 AS x FROM payroll WHERE id = ? AND paid_at IS NULL", [String(req.params.id)]))) {
      throw new HttpError(409, "الراتب مدفوع أو غير موجود");
    }
    res.json({ ok: true });
  });

  router.post("/payroll/:id/pay", async (req, res) => {
    const db = await getDb();
    const id = String(req.params.id);
    const today = todayISO();
    await db.tx(async (t) => {
      // Only an unpaid row can be updated, so a second click pays nothing.
      const changed = await t.run("UPDATE payroll SET paid_at = ? WHERE id = ? AND paid_at IS NULL", [today, id]);
      const row = await t.get("SELECT * FROM payroll WHERE id = ?", [id]);
      if (!row) throw new HttpError(404, "الراتب غير موجود");
      if (!changed) throw new HttpError(409, "تم صرف هذا الراتب من قبل");
      const employee = await findEmployee(t, row.employee_id, true);
      const open = await t.all("SELECT * FROM advances WHERE employee_id = ? AND repaid < amount ORDER BY date, created_at",
        [employee.id]);
      const slip = toPayslip({ ...row, advance_deduction: Math.min(n(row.advance_deduction), openAdvance(open, employee.id)) });
      const { earned } = payAmounts(slip);
      // Take the advance from the oldest ones first and remember how, to be able to undo it.
      let left = slip.advanceDeduction;
      const allocation: [string, number][] = [];
      for (const a of open) {
        const take = round2(Math.min(left, n(a.amount) - n(a.repaid)));
        if (take <= 0) continue;
        await t.run("UPDATE advances SET repaid = repaid + ? WHERE id = ?", [take, a.id]);
        allocation.push([a.id, take]);
        left = round2(left - take);
      }
      await t.run("UPDATE payroll SET advance_deduction = ?, advance_alloc = ? WHERE id = ?",
        [slip.advanceDeduction, JSON.stringify(allocation), id]);
      if (earned > 0) {
        await addTransaction(t, {
          date: today, type: "salaries", amount: earned, approved: true, source: "payroll", refId: id,
          createdBy: res.locals.user.id, description: `راتب ${employee.name} عن شهر ${row.month}`,
        });
      }
    });
    res.json({ ok: true });
  });

  return router;
}
