import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import type {
  CollectionRow, ContractData, Customer, CustomerHistory, CustomerSummary, ProjectProfit, ReceiptData, Settings, Unit,
} from "@shared/sales";
import { addMonthsISO, round2, todayISO } from "@shared/finance";
import { requireRole } from "../lib/auth";
import { getDb, type Executor } from "../lib/db";
import { date, HttpError, longText, parse, text } from "../lib/http";

const n = (v: unknown) => Number(v ?? 0);
const day = (v: unknown) => String(v ?? "").slice(0, 10);
const orNull = (v: unknown) => (v == null ? null : Number(v));

/** A unit is sold when a sale has its number, so the two can never disagree. */
export async function listUnits(t: Executor, projectId: string): Promise<Unit[]> {
  const rows = await t.all(
    `SELECT u.*, c.name AS reserved_name FROM units u LEFT JOIN customers c ON c.id = u.reserved_for
     WHERE u.project_id = ?`,
    [projectId],
  );
  const sales = await t.all("SELECT unit_no, buyer, customer_id FROM project_sales WHERE project_id = ?", [projectId]);
  const sold = new Map(sales.map((s) => [String(s.unit_no).toLowerCase(), s]));
  return rows
    .map((u): Unit => {
      const sale = sold.get(String(u.unit_no).toLowerCase());
      return {
        id: u.id, unitNo: u.unit_no, floor: orNull(u.floor), area: orNull(u.area), price: orNull(u.price),
        notes: u.notes ?? "",
        status: sale ? "sold" : u.reserved_for ? "reserved" : "available",
        customerId: sale ? sale.customer_id : u.reserved_for,
        customerName: sale ? sale.buyer : u.reserved_name,
      };
    })
    .sort((a, b) => a.unitNo.localeCompare(b.unitNo, "en", { numeric: true }));
}

const toCustomer = (r: any): Customer => ({
  id: r.id, name: r.name, phone: r.phone, nationalId: r.national_id, address: r.address, notes: r.notes ?? "",
});

const customerBody = z.object({
  name: text,
  phone: longText.max(50).default(""),
  nationalId: longText.max(50).default(""),
  address: longText.max(191).default(""),
  notes: longText.default(""),
});

const DEFAULT_SETTINGS: Settings = {
  companyName: "شركتنا للتطوير العقاري",
  companyAddress: "",
  companyPhone: "",
  contractTerms: [
    "يقر الطرف الثاني بأنه عاين الوحدة المبيعة معاينة تامة نافية للجهالة.",
    "يلتزم الطرف الثاني بسداد الأقساط في مواعيدها المحددة بالجدول المرفق.",
    "يلتزم الطرف الأول بتسليم الوحدة بعد سداد المستحقات وفقاً لما يتفق عليه الطرفان.",
  ].join("\n"),
};

async function readSettings(t: Executor): Promise<Settings> {
  const rows = await t.all("SELECT name, value FROM settings");
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.name, r.value])) };
}

/** Everything a buyer has paid for one sale: the first payment plus paid installments. */
function paidOf(sale: any, installments: any[]) {
  if (sale.payment_method !== "تقسيط") return n(sale.price);
  return round2(n(sale.down_payment) + installments.filter((i) => i.sale_id === sale.id && n(i.paid))
    .reduce((a, i) => a + n(i.amount), 0));
}

async function findCustomer(t: Executor, id: string) {
  const row = await t.get("SELECT * FROM customers WHERE id = ?", [id]);
  if (!row) throw new HttpError(404, "العميل غير موجود");
  return row;
}

/** Customers, contracts, receipts, collections and project profit. Managers and accountants only. */
export function salesRouter() {
  const router = Router();
  router.use(requireRole("manager", "accountant"));

  router.get("/customers", async (_req, res) => {
    const db = await getDb();
    const customers = await db.all("SELECT * FROM customers ORDER BY name");
    const sales = await db.all("SELECT * FROM project_sales");
    const installments = await db.all("SELECT * FROM project_installments");
    const today = todayISO();
    res.json(customers.map((c): CustomerSummary => {
      const own = sales.filter((s) => s.customer_id === c.id);
      const ids = new Set(own.map((s) => s.id));
      return {
        ...toCustomer(c),
        units: own.length,
        value: round2(own.reduce((a, s) => a + n(s.price), 0)),
        paid: round2(own.reduce((a, s) => a + paidOf(s, installments), 0)),
        overdue: round2(installments.filter((i) => ids.has(i.sale_id) && !n(i.paid) && day(i.due_date) < today)
          .reduce((a, i) => a + n(i.amount), 0)),
      };
    }));
  });

  router.post("/customers", async (req, res) => {
    const b = parse(customerBody, req.body);
    const db = await getDb();
    const id = crypto.randomUUID();
    await db.run("INSERT INTO customers (id, name, phone, national_id, address, notes) VALUES (?, ?, ?, ?, ?, ?)",
      [id, b.name, b.phone, b.nationalId, b.address, b.notes]);
    res.status(201).json(toCustomer(await findCustomer(db, id)));
  });

  router.put("/customers/:id", async (req, res) => {
    const b = parse(customerBody, req.body);
    const db = await getDb();
    const id = String(req.params.id);
    await db.tx(async (t) => {
      await findCustomer(t, id);
      await t.run("UPDATE customers SET name = ?, phone = ?, national_id = ?, address = ?, notes = ? WHERE id = ?",
        [b.name, b.phone, b.nationalId, b.address, b.notes, id]);
      // Sales and installments keep a copy of the name for lists and reports.
      await t.run("UPDATE project_installments SET buyer = ? WHERE sale_id IN (SELECT id FROM project_sales WHERE customer_id = ?)", [b.name, id]);
      await t.run("UPDATE project_sales SET buyer = ? WHERE customer_id = ?", [b.name, id]);
    });
    res.json({ ok: true });
  });

  router.delete("/customers/:id", async (req, res) => {
    const db = await getDb();
    const id = String(req.params.id);
    await db.tx(async (t) => {
      await findCustomer(t, id);
      if (await t.get("SELECT 1 AS x FROM project_sales WHERE customer_id = ? LIMIT 1", [id])) {
        throw new HttpError(409, "لا يمكن حذف عميل له عمليات شراء");
      }
      await t.run("UPDATE units SET reserved_for = NULL WHERE reserved_for = ?", [id]);
      await t.run("DELETE FROM customers WHERE id = ?", [id]);
    });
    res.status(204).end();
  });

  router.get("/customers/:id", async (req, res) => {
    const db = await getDb();
    const customer = await findCustomer(db, String(req.params.id));
    const sales = await db.all(
      `SELECT s.*, p.name AS project_name FROM project_sales s JOIN projects p ON p.id = s.project_id
       WHERE s.customer_id = ? ORDER BY s.date DESC`, [customer.id]);
    const installments = await db.all(
      "SELECT i.* FROM project_installments i JOIN project_sales s ON s.id = i.sale_id WHERE s.customer_id = ?", [customer.id]);
    const reservations = await db.all(
      "SELECT u.unit_no, u.project_id, p.name AS project_name FROM units u JOIN projects p ON p.id = u.project_id WHERE u.reserved_for = ?",
      [customer.id]);
    const refs = new Set([...sales.map((s) => s.id), ...installments.map((i) => i.id)]);
    const payments = (await db.all("SELECT * FROM transactions WHERE source IN ('sale', 'installment') ORDER BY date DESC, receipt_no DESC"))
      .filter((t) => refs.has(t.ref_id));
    const body: CustomerHistory = {
      customer: toCustomer(customer),
      sales: sales.map((s) => ({
        id: s.id, projectId: s.project_id, projectName: s.project_name, unitNo: s.unit_no, date: day(s.date),
        price: n(s.price), paid: paidOf(s, installments), contractNo: orNull(s.contract_no),
      })),
      reservations: reservations.map((r) => ({ projectId: r.project_id, projectName: r.project_name, unitNo: r.unit_no })),
      payments: payments.map((t) => ({
        id: t.id, date: day(t.date), amount: n(t.amount), description: t.description, receiptNo: orNull(t.receipt_no),
      })),
    };
    res.json(body);
  });

  router.get("/settings", async (_req, res) => void res.json(await readSettings(await getDb())));

  router.put("/settings", requireRole("manager"), async (req, res) => {
    const body = parse(z.object({
      companyName: text,
      companyAddress: longText,
      companyPhone: longText.max(100),
      contractTerms: longText.max(10_000),
    }), req.body);
    const db = await getDb();
    await db.tx(async (t) => {
      for (const [name, value] of Object.entries(body)) {
        await t.run("DELETE FROM settings WHERE name = ?", [name]);
        await t.run("INSERT INTO settings (name, value) VALUES (?, ?)", [name, value]);
      }
    });
    res.json(await readSettings(db));
  });

  router.get("/sales/:id/contract", async (req, res) => {
    const db = await getDb();
    const sale = await db.get("SELECT * FROM project_sales WHERE id = ?", [String(req.params.id)]);
    if (!sale) throw new HttpError(404, "عملية البيع غير موجودة");
    const project = await db.get("SELECT * FROM projects WHERE id = ?", [sale.project_id]);
    const unit = await db.get("SELECT * FROM units WHERE project_id = ? AND LOWER(unit_no) = LOWER(?)",
      [sale.project_id, sale.unit_no]);
    const installments = await db.all("SELECT * FROM project_installments WHERE sale_id = ? ORDER BY due_date", [sale.id]);
    const body: ContractData = {
      settings: await readSettings(db),
      contractNo: orNull(sale.contract_no),
      date: day(sale.date),
      project: { name: project.name, location: project.location },
      unit: { unitNo: sale.unit_no, floor: orNull(unit?.floor), area: sale.area },
      customer: toCustomer(await findCustomer(db, sale.customer_id)),
      price: n(sale.price),
      downPayment: orNull(sale.down_payment),
      paymentMethod: sale.payment_method,
      terms: sale.terms,
      installments: installments.map((i) => ({ dueDate: day(i.due_date), amount: n(i.amount) })),
    };
    res.json(body);
  });

  router.get("/receipts/:id", async (req, res) => {
    const db = await getDb();
    const row = await db.get("SELECT * FROM transactions WHERE id = ? AND source IN ('sale', 'installment')",
      [String(req.params.id)]);
    if (!row) throw new HttpError(404, "الإيصال غير موجود");
    const sale = await db.get(
      `SELECT * FROM project_sales WHERE id = ?
       OR id = (SELECT sale_id FROM project_installments WHERE id = ?)`, [row.ref_id, row.ref_id]);
    const project = row.project_id ? await db.get("SELECT name FROM projects WHERE id = ?", [row.project_id]) : null;
    const body: ReceiptData = {
      settings: await readSettings(db),
      receiptNo: orNull(row.receipt_no),
      date: day(row.date),
      amount: n(row.amount),
      payMethod: row.pay_method,
      description: row.description,
      customerName: sale?.buyer ?? null,
      projectName: project?.name ?? null,
      unitNo: sale?.unit_no ?? null,
    };
    res.json(body);
  });

  router.get("/collections", async (_req, res) => {
    const db = await getDb();
    const today = todayISO();
    const rows = await db.all(
      `SELECT i.*, p.name AS project_name, c.phone AS phone FROM project_installments i
       JOIN projects p ON p.id = i.project_id
       JOIN project_sales s ON s.id = i.sale_id
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE i.paid = 0 AND i.due_date <= ? ORDER BY i.due_date`,
      [addMonthsISO(today, 1)],
    );
    const notes = await db.all("SELECT * FROM followups ORDER BY date, created_at");
    const latest = new Map(notes.map((f) => [f.installment_id, f]));
    res.json(rows.map((r): CollectionRow => ({
      id: r.id, projectId: r.project_id, projectName: r.project_name, unitNo: r.unit_no, buyer: r.buyer,
      phone: r.phone ?? "", amount: n(r.amount), dueDate: day(r.due_date),
      daysLate: Math.max(0, Math.round((Date.parse(today) - Date.parse(day(r.due_date))) / 86_400_000)),
      lastNote: latest.get(r.id)?.note ?? null,
      lastNoteDate: latest.has(r.id) ? day(latest.get(r.id).date) : null,
    })));
  });

  router.post("/collections/:id/notes", async (req, res) => {
    const body = parse(z.object({ note: text, date: date.optional() }), req.body);
    const db = await getDb();
    const id = String(req.params.id);
    if (!(await db.get("SELECT 1 AS x FROM project_installments WHERE id = ?", [id]))) {
      throw new HttpError(404, "القسط غير موجود");
    }
    await db.run("INSERT INTO followups (id, installment_id, note, date) VALUES (?, ?, ?, ?)",
      [crypto.randomUUID(), id, body.note, body.date ?? todayISO()]);
    res.status(201).json({ ok: true });
  });

  router.get("/profit", async (_req, res) => {
    const db = await getDb();
    const projects = await db.all("SELECT * FROM projects ORDER BY created_at DESC, name");
    const sales = await db.all("SELECT * FROM project_sales");
    const installments = await db.all("SELECT * FROM project_installments");
    const costs = await db.all("SELECT project_id, amount FROM project_costs");
    // Expenses entered by hand for a project are not in project_costs.
    const manual = await db.all(
      "SELECT project_id, amount FROM transactions WHERE source = 'manual' AND approved = 1 AND type <> 'revenue' AND project_id IS NOT NULL");
    const units = await db.all("SELECT * FROM units");
    res.json(projects.map((p): ProjectProfit => {
      const own = sales.filter((s) => s.project_id === p.id);
      const soldNos = new Set(own.map((s) => String(s.unit_no).toLowerCase()));
      const salesValue = round2(own.reduce((a, s) => a + n(s.price), 0));
      const collected = round2(own.reduce((a, s) => a + paidOf(s, installments), 0));
      const ownIds = new Set(own.map((s) => s.id));
      return {
        id: p.id, name: p.name, totalUnits: n(p.units), soldUnits: own.length, salesValue, collected,
        outstanding: round2(installments.filter((i) => ownIds.has(i.sale_id) && !n(i.paid)).reduce((a, i) => a + n(i.amount), 0)),
        cost: round2([...costs, ...manual].filter((c) => c.project_id === p.id).reduce((a, c) => a + n(c.amount), 0)),
        unsoldValue: round2(units.filter((u) => u.project_id === p.id && !soldNos.has(String(u.unit_no).toLowerCase()))
          .reduce((a, u) => a + n(u.price), 0)),
      };
    }));
  });

  return router;
}
