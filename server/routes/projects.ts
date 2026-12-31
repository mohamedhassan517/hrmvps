import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import type { SessionUser } from "@shared/api";
import { addMonthsISO, round2, todayISO } from "@shared/finance";
import { requireRole } from "../lib/auth";
import { getDb } from "../lib/db";
import { listUnits } from "./sales";
import { amountOrZero, date, HttpError, longText, money, parse, text } from "../lib/http";
import { addTransaction, toCost, toInstallment, toProject, toSale } from "../lib/records";
import { findOrCreateCustomer, nextNumber } from "../lib/records";
import { findProject, isFinance } from "./accounting";

const finance = requireRole("manager", "accountant");

const projectBody = z.object({
  name: text,
  location: text,
  floors: z.coerce.number().int().min(1).max(500),
  units: z.coerce.number().int().min(1).max(100_000),
});

const costBody = z
  .object({
    type: z.enum(["construction", "operation", "expense", "other"]),
    customTypeLabel: longText.nullish(),
    amount: money,
    date,
    note: longText.default(""),
  })
  .refine((c) => c.type !== "other" || Boolean(c.customTypeLabel), { path: ["customTypeLabel"] });

const saleBody = z.object({
  unitNo: text,
  buyer: text.optional(),
  customerId: z.string().nullish(),
  phone: longText.default(""),
  payMethod: z.enum(["cash", "cheque", "transfer"]).default("cash"),
  price: money,
  date,
  area: longText.nullish(),
  terms: longText.nullish(),
  plan: z
    .object({
      downPayment: amountOrZero,
      monthlyAmount: money,
      months: z.coerce.number().int().min(1).max(360),
      firstDueDate: date,
    })
    .nullish(),
}).refine((s) => s.buyer || s.customerId, { path: ["buyer"] });

const unitFields = {
  floor: z.coerce.number().int().min(-5).max(500).nullish(),
  area: amountOrZero.nullish(),
  price: amountOrZero.nullish(),
  notes: longText.default(""),
};

const costLabel = { construction: "إنشاء", operation: "تشغيل", expense: "مصروفات" } as const;

const floorPlan = ({ floors, perFloor }: { floors: number; perFloor: number }) =>
  Array.from({ length: floors * perFloor }, (_, i) => {
    const floor = Math.floor(i / perFloor) + 1;
    return { unitNo: String(floor * 100 + (i % perFloor) + 1), floor, notes: "" };
  });

export function projectsRouter() {
  const router = Router();

  router.post("/", finance, async (req, res) => {
    const body = parse(projectBody, req.body);
    const db = await getDb();
    const id = crypto.randomUUID();
    await db.run("INSERT INTO projects (id, name, location, floors, units, created_at) VALUES (?, ?, ?, ?, ?, ?)", [
      id, body.name, body.location, body.floors, body.units, todayISO(),
    ]);
    res.status(201).json(toProject(await findProject(db, id)));
  });

  router.get("/:id", async (req, res) => {
    const db = await getDb();
    const project = await findProject(db, String(req.params.id));
    const full = isFinance(res.locals.user);
    const rows = async (sql: string) => (full ? db.all(sql, [project.id]) : []);
    res.json({
      project: toProject(project),
      costs: (await rows("SELECT * FROM project_costs WHERE project_id = ? ORDER BY date DESC")).map(toCost),
      sales: (await rows(`SELECT s.*, (SELECT t.id FROM transactions t WHERE t.ref_id = s.id AND t.source = 'sale' LIMIT 1) AS receipt_id
        FROM project_sales s WHERE s.project_id = ? ORDER BY s.date DESC`)).map(toSale),
      installments: (await rows(`SELECT i.*, (SELECT t.id FROM transactions t WHERE t.ref_id = i.id AND t.source = 'installment' LIMIT 1) AS receipt_id
        FROM project_installments i WHERE i.project_id = ? ORDER BY i.due_date`)).map(toInstallment),
      units: full ? await listUnits(db, project.id) : [],
    });
  });

  router.delete("/:id", requireRole("manager"), async (req, res) => {
    const db = await getDb();
    await db.tx(async (t) => {
      const project = await findProject(t, String(req.params.id), true);
      if (await t.get("SELECT 1 AS x FROM project_sales WHERE project_id = ? LIMIT 1", [project.id])) {
        throw new HttpError(409, "احذف عمليات البيع أولاً");
      }
      await t.run("DELETE FROM transactions WHERE project_id = ?", [project.id]);
      await t.run("DELETE FROM project_costs WHERE project_id = ?", [project.id]);
      await t.run("DELETE FROM units WHERE project_id = ?", [project.id]);
      await t.run("DELETE FROM projects WHERE id = ?", [project.id]);
    });
    res.status(204).end();
  });

  // Adds one unit, or a whole floor plan: units 101, 102 ... 201, 202 ...
  router.post("/:id/units", finance, async (req, res) => {
    const body = parse(
      z.union([
        z.object({ unitNo: text, ...unitFields }),
        z.object({
          floors: z.coerce.number().int().min(1).max(200),
          perFloor: z.coerce.number().int().min(1).max(99),
          area: unitFields.area,
          price: unitFields.price,
        }),
      ]),
      req.body,
    );
    const db = await getDb();
    let added = 0;
    await db.tx(async (t) => {
      const project = await findProject(t, String(req.params.id), true);
      const existing = await t.all("SELECT unit_no FROM units WHERE project_id = ?", [project.id]);
      const taken = new Set(existing.map((u) => String(u.unit_no).toLowerCase()));
      const wanted =
        "unitNo" in body
          ? [{ unitNo: body.unitNo, floor: body.floor ?? null, notes: body.notes }]
          : floorPlan(body as { floors: number; perFloor: number });
      const fresh = wanted.filter((u) => !taken.has(u.unitNo.toLowerCase()));
      if (!fresh.length) throw new HttpError(409, "الوحدات موجودة بالفعل");
      if (taken.size + fresh.length > Number(project.units)) {
        throw new HttpError(409, `عدد وحدات المشروع ${Number(project.units)} فقط، والمسجل ${taken.size}`);
      }
      for (const u of fresh) {
        await t.run(
          "INSERT INTO units (id, project_id, unit_no, floor, area, price, notes) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [crypto.randomUUID(), project.id, u.unitNo, u.floor, body.area || null, body.price || null, u.notes],
        );
      }
      added = fresh.length;
    });
    res.status(201).json({ added });
  });

  router.put("/:id/units/:unitId", finance, async (req, res) => {
    const body = parse(z.object({ ...unitFields, customerId: z.string().nullish() }), req.body);
    const db = await getDb();
    await db.tx(async (t) => {
      const project = await findProject(t, String(req.params.id), true);
      const unit = (await listUnits(t, project.id)).find((u) => u.id === String(req.params.unitId));
      if (!unit) throw new HttpError(404, "الوحدة غير موجودة");
      if (unit.status === "sold" && body.customerId) throw new HttpError(409, "الوحدة مباعة");
      if (body.customerId && !(await t.get("SELECT 1 AS x FROM customers WHERE id = ?", [body.customerId]))) {
        throw new HttpError(404, "العميل غير موجود");
      }
      await t.run("UPDATE units SET floor = ?, area = ?, price = ?, notes = ?, reserved_for = ? WHERE id = ?", [
        body.floor ?? null, body.area || null, body.price || null, body.notes, body.customerId || null, unit.id,
      ]);
    });
    res.json({ ok: true });
  });

  router.delete("/:id/units/:unitId", finance, async (req, res) => {
    const db = await getDb();
    await db.tx(async (t) => {
      const project = await findProject(t, String(req.params.id), true);
      const unit = (await listUnits(t, project.id)).find((u) => u.id === String(req.params.unitId));
      if (!unit) throw new HttpError(404, "الوحدة غير موجودة");
      if (unit.status === "sold") throw new HttpError(409, "لا يمكن حذف وحدة مباعة");
      await t.run("DELETE FROM units WHERE id = ?", [unit.id]);
    });
    res.status(204).end();
  });

  router.post("/:id/costs", finance, async (req, res) => {
    const body = parse(costBody, req.body);
    const user: SessionUser = res.locals.user;
    const db = await getDb();
    await db.tx(async (t) => {
      const project = await findProject(t, String(req.params.id), true);
      const custom = body.type === "other" ? body.customTypeLabel! : null;
      const id = crypto.randomUUID();
      await t.run(
        "INSERT INTO project_costs (id, project_id, type, amount, date, note) VALUES (?, ?, ?, ?, ?, ?)",
        [id, project.id, body.type, body.amount, body.date,
          custom ? JSON.stringify({ note: body.note, customTypeLabel: custom }) : body.note],
      );
      await addTransaction(t, {
        date: body.date, type: "expense", amount: body.amount, approved: true, source: "cost", refId: id,
        projectId: project.id, createdBy: user.id,
        description: `تكلفة ${custom ?? costLabel[body.type as keyof typeof costLabel]} لمشروع ${project.name}`,
      });
    });
    res.status(201).json({ ok: true });
  });

  router.post("/:id/sales", finance, async (req, res) => {
    const body = parse(saleBody, req.body);
    const plan = body.plan;
    if (plan && plan.downPayment > body.price) throw new HttpError(400, "المقدم أكبر من السعر");
    const user: SessionUser = res.locals.user;
    const db = await getDb();
    const id = crypto.randomUUID();
    await db.tx(async (t) => {
      // Locking the project row serialises concurrent sales of the same unit.
      const project = await findProject(t, String(req.params.id), true);
      const sold = await t.all("SELECT unit_no FROM project_sales WHERE project_id = ?", [project.id]);
      if (sold.some((s) => String(s.unit_no).trim().toLowerCase() === body.unitNo.toLowerCase())) {
        throw new HttpError(409, `الوحدة ${body.unitNo} مباعة بالفعل`);
      }
      if (sold.length >= Number(project.units)) throw new HttpError(409, "تم بيع كل وحدات المشروع");
      let customerId = body.customerId ?? "";
      let buyer = body.buyer ?? "";
      if (customerId) {
        const customer = await t.get("SELECT name FROM customers WHERE id = ?", [customerId]);
        if (!customer) throw new HttpError(404, "العميل غير موجود");
        buyer = customer.name;
      } else {
        customerId = await findOrCreateCustomer(t, buyer, body.phone);
      }
      const unit = (await listUnits(t, project.id)).find((u) => u.unitNo.toLowerCase() === body.unitNo.toLowerCase());
      if (unit?.status === "reserved" && unit.customerId !== customerId) {
        throw new HttpError(409, `الوحدة ${unit.unitNo} محجوزة للعميل ${unit.customerName}`);
      }
      const unitNo = unit?.unitNo ?? body.unitNo;
      if (unit) {
        await t.run("UPDATE units SET reserved_for = NULL WHERE id = ?", [unit.id]);
      } else {
        const count = await t.get("SELECT COUNT(*) AS c FROM units WHERE project_id = ?", [project.id]);
        if (Number(count.c) >= Number(project.units)) {
          throw new HttpError(409, "كل وحدات المشروع مسجلة، اختر رقم وحدة من القائمة");
        }
        await t.run("INSERT INTO units (id, project_id, unit_no, price) VALUES (?, ?, ?, ?)", [
          crypto.randomUUID(), project.id, unitNo, body.price,
        ]);
      }
      const area = body.area || (unit?.area ? String(unit.area) : null);
      await t.run(
        `INSERT INTO project_sales (id, project_id, unit_no, buyer, price, date, terms, area, payment_method,
           down_payment, customer_id, contract_no)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, project.id, unitNo, buyer, body.price, body.date, body.terms || null, area,
          plan ? "تقسيط" : "كاش", plan ? plan.downPayment : null, customerId, await nextNumber(t, "contract")],
      );
      const received = plan ? plan.downPayment : body.price;
      if (received > 0) {
        await addTransaction(t, {
          date: body.date, type: "revenue", amount: received, approved: true, source: "sale", refId: id,
          projectId: project.id, createdBy: user.id, payMethod: body.payMethod,
          description: plan
            ? `بيع بالتقسيط لوحدة ${unitNo} من مشروع ${project.name} (مقدم)`
            : `بيع وحدة ${unitNo} من مشروع ${project.name} إلى ${buyer}`,
        });
      }
      for (let i = 0; plan && i < plan.months; i++) {
        await t.run(
          `INSERT INTO project_installments (id, project_id, sale_id, unit_no, buyer, amount, due_date, paid)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
          [crypto.randomUUID(), project.id, id, unitNo, buyer, round2(plan.monthlyAmount),
            addMonthsISO(plan.firstDueDate, i)],
        );
      }
    });
    res.status(201).json(toSale(await db.get("SELECT * FROM project_sales WHERE id = ?", [id])));
  });

  router.delete("/:id/sales/:saleId", finance, async (req, res) => {
    const db = await getDb();
    await db.tx(async (t) => {
      const project = await findProject(t, String(req.params.id), true);
      const sale = await t.get("SELECT * FROM project_sales WHERE id = ? AND project_id = ?", [
        String(req.params.saleId), project.id,
      ]);
      if (!sale) throw new HttpError(404, "عملية البيع غير موجودة");
      const paid = await t.get("SELECT 1 AS x FROM project_installments WHERE sale_id = ? AND paid = 1 LIMIT 1", [sale.id]);
      if (paid && res.locals.user.role !== "manager") {
        throw new HttpError(403, "حذف بيع له أقساط مسددة للمدير فقط");
      }
      await t.run(
        `DELETE FROM transactions WHERE ref_id = ?
         OR ref_id IN (SELECT id FROM project_installments WHERE sale_id = ?)`,
        [sale.id, sale.id],
      );
      // Records from earlier versions have no link, so match their exact text.
      await t.run("DELETE FROM transactions WHERE ref_id IS NULL AND project_id = ? AND description IN (?, ?, ?)", [
        project.id,
        `بيع وحدة ${sale.unit_no} من مشروع ${project.name} إلى ${sale.buyer}`,
        `بيع بالتقسيط لوحدة ${sale.unit_no} من مشروع ${project.name} (مقدم)`,
        `سداد قسط وحدة ${sale.unit_no} من ${sale.buyer}`,
      ]);
      await t.run("DELETE FROM followups WHERE installment_id IN (SELECT id FROM project_installments WHERE sale_id = ?)", [sale.id]);
      await t.run("DELETE FROM project_installments WHERE sale_id = ?", [sale.id]);
      await t.run("DELETE FROM project_sales WHERE id = ?", [sale.id]);
    });
    res.status(204).end();
  });

  return router;
}

export function installmentsRouter() {
  const router = Router();

  router.post("/:id/pay", finance, async (req, res) => {
    const body = parse(
      z.object({ date: date.optional(), payMethod: z.enum(["cash", "cheque", "transfer"]).default("cash") }),
      req.body,
    );
    const when = body.date ?? todayISO();
    const db = await getDb();
    await db.tx(async (t) => {
      const id = String(req.params.id);
      // Only an unpaid installment can be updated, so a second click records nothing.
      const changed = await t.run("UPDATE project_installments SET paid = 1, paid_at = ? WHERE id = ? AND paid = 0", [when, id]);
      const row = await t.get("SELECT * FROM project_installments WHERE id = ?", [id]);
      if (!row) throw new HttpError(404, "القسط غير موجود");
      if (!changed) throw new HttpError(409, "تم سداد هذا القسط من قبل");
      await addTransaction(t, {
        date: when, type: "revenue", amount: Number(row.amount), approved: true, source: "installment",
        refId: id, projectId: row.project_id, createdBy: res.locals.user.id, payMethod: body.payMethod,
        description: `سداد قسط وحدة ${row.unit_no} من ${row.buyer}`,
      });
    });
    res.json({ ok: true });
  });

  return router;
}
