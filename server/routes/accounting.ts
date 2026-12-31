import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import type { SessionUser } from "@shared/api";
import { round2, todayISO } from "@shared/finance";
import { requireRole } from "../lib/auth";
import { getDb, type Executor } from "../lib/db";
import { amountOrZero, date, HttpError, money, parse, text } from "../lib/http";
import { addTransaction, toCost, toInstallment, toItem, toMovement, toProject, toSale, toTransaction } from "../lib/records";
import { unpayPayslip } from "./hr";

export const isFinance = (u: SessionUser) => u.role === "manager" || u.role === "accountant";
const finance = requireRole("manager", "accountant");

export function accountingRouter() {
  const router = Router();

  router.get("/snapshot", async (_req, res) => {
    const user: SessionUser = res.locals.user;
    const full = isFinance(user);
    const db = await getDb();
    const transactions = full
      ? await db.all("SELECT * FROM transactions ORDER BY date DESC, created_at DESC")
      : await db.all("SELECT * FROM transactions WHERE created_by = ? ORDER BY date DESC, created_at DESC", [user.id]);
    const movements = (await db.all("SELECT * FROM inventory_movements ORDER BY date DESC, created_at DESC")).map(toMovement);
    const items = (await db.all("SELECT * FROM inventory_items ORDER BY name")).map(toItem);
    res.json({
      transactions: transactions.map(toTransaction),
      // Employees manage quantities but do not see prices, sales or costs.
      items: full ? items : items.map((i) => ({ ...i, avgCost: 0 })),
      movements: full ? movements : movements.map((m) => ({ ...m, unitPrice: 0, total: 0 })),
      projects: (await db.all("SELECT * FROM projects ORDER BY created_at DESC, name")).map(toProject),
      costs: full ? (await db.all("SELECT * FROM project_costs ORDER BY date DESC")).map(toCost) : [],
      sales: full ? (await db.all("SELECT * FROM project_sales ORDER BY date DESC")).map(toSale) : [],
      due: full
        ? (await db.all(
            `SELECT i.*, p.name AS project_name FROM project_installments i
             JOIN projects p ON p.id = i.project_id
             WHERE i.paid = 0 AND i.due_date <= ? ORDER BY i.due_date`,
            [todayISO()],
          )).map((r) => ({ ...toInstallment(r), projectName: r.project_name }))
        : [],
    });
  });

  const entry = z.object({
    date,
    type: z.enum(["revenue", "expense", "salaries"]),
    description: text,
    amount: money,
    projectId: z.string().nullish(),
  });

  router.post("/transactions", async (req, res) => {
    const body = parse(entry, req.body);
    const user: SessionUser = res.locals.user;
    const db = await getDb();
    if (body.projectId) await findProject(db, body.projectId);
    const created = await addTransaction(db, {
      date: body.date, type: body.type, description: body.description, amount: body.amount,
      projectId: body.projectId || null, approved: isFinance(user), source: "manual", createdBy: user.id,
    });
    res.status(201).json(created);
  });

  router.post("/transactions/:id/approve", finance, async (req, res) => {
    const db = await getDb();
    const id = String(req.params.id);
    if (!(await db.get("SELECT 1 AS x FROM transactions WHERE id = ?", [id]))) {
      throw new HttpError(404, "المعاملة غير موجودة");
    }
    await db.run("UPDATE transactions SET approved = 1 WHERE id = ?", [id]);
    res.json(toTransaction(await db.get("SELECT * FROM transactions WHERE id = ?", [id])));
  });

  // Deleting an entry also reverses what created it, so stock and installments stay consistent.
  router.delete("/transactions/:id", finance, async (req, res) => {
    const db = await getDb();
    await db.tx(async (t) => {
      const row = await t.get(`SELECT * FROM transactions WHERE id = ?${t.forUpdate}`, [String(req.params.id)]);
      if (!row) throw new HttpError(404, "المعاملة غير موجودة");
      if (Number(row.approved) && res.locals.user.role !== "manager") {
        throw new HttpError(403, "حذف المعاملات المعتمدة للمدير فقط");
      }
      if (row.source === "sale") throw new HttpError(409, "لحذف قيد بيع احذف عملية البيع من صفحة المشروع");
      if (row.ref_id) await reverse(t, row);
      await t.run("DELETE FROM transactions WHERE id = ?", [row.id]);
    });
    res.status(204).end();
  });

  router.post("/inventory/items", finance, async (req, res) => {
    const body = parse(
      z.object({ name: text, unit: text, quantity: amountOrZero, min: amountOrZero, unitCost: amountOrZero.default(0) }),
      req.body,
    );
    const db = await getDb();
    const id = crypto.randomUUID();
    await db.run(
      "INSERT INTO inventory_items (id, name, quantity, unit, min, avg_cost, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [id, body.name, body.quantity, body.unit, body.min, body.unitCost, todayISO()],
    );
    res.status(201).json(toItem(await db.get("SELECT * FROM inventory_items WHERE id = ?", [id])));
  });

  router.delete("/inventory/items/:id", finance, async (req, res) => {
    const db = await getDb();
    const id = String(req.params.id);
    await db.tx(async (t) => {
      if (await t.get("SELECT 1 AS x FROM inventory_movements WHERE item_id = ? LIMIT 1", [id])) {
        throw new HttpError(409, "لا يمكن حذف مادة لها حركات مخزنية");
      }
      if (!(await t.run("DELETE FROM inventory_items WHERE id = ?", [id]))) {
        throw new HttpError(404, "المادة غير موجودة");
      }
    });
    res.status(204).end();
  });

  router.post("/inventory/receipt", async (req, res) => {
    const body = parse(z.object({ itemId: text, qty: money, unitPrice: money, supplier: text, date }), req.body);
    const user: SessionUser = res.locals.user;
    const db = await getDb();
    await db.tx(async (t) => {
      const item = await findItem(t, body.itemId);
      const total = round2(body.qty * body.unitPrice);
      const onHand = Number(item.quantity);
      const average = round2((onHand * (Number(item.avg_cost) || body.unitPrice) + total) / (onHand + body.qty));
      await t.run("UPDATE inventory_items SET quantity = ?, avg_cost = ?, updated_at = ? WHERE id = ?", [
        round2(onHand + body.qty), average, body.date, body.itemId,
      ]);
      const movementId = await addMovement(t, "in", body.itemId, body.qty, body.unitPrice, body.supplier, body.date, null);
      await addTransaction(t, {
        date: body.date, type: "expense", amount: total, approved: isFinance(user), createdBy: user.id,
        source: "inventory_receipt", refId: movementId,
        description: `[INV-RECEIPT] شراء ${item.name} من ${body.supplier} (${body.qty} ${item.unit} × ${body.unitPrice})`,
      });
    });
    res.status(201).json({ ok: true });
  });

  router.post("/inventory/issue", async (req, res) => {
    const body = parse(
      z.object({ itemId: text, qty: money, projectId: text, unitPrice: amountOrZero.optional(), date }),
      req.body,
    );
    const user: SessionUser = res.locals.user;
    const db = await getDb();
    await db.tx(async (t) => {
      const item = await findItem(t, body.itemId);
      const project = await findProject(t, body.projectId);
      if (body.qty > Number(item.quantity)) {
        throw new HttpError(409, `الكمية المتاحة ${Number(item.quantity)} ${item.unit} فقط`);
      }
      const price = Number(item.avg_cost) || body.unitPrice || 0;
      if (price <= 0) throw new HttpError(400, "لا توجد تكلفة مسجلة لهذه المادة، أدخل سعر الوحدة");
      const total = round2(body.qty * price);
      await t.run("UPDATE inventory_items SET quantity = ?, updated_at = ? WHERE id = ?", [
        round2(Number(item.quantity) - body.qty), body.date, body.itemId,
      ]);
      const movementId = await addMovement(t, "out", body.itemId, body.qty, price, project.name, body.date, project.id);
      await t.run(
        "INSERT INTO project_costs (id, project_id, type, amount, date, note, ref_id) VALUES (?, ?, 'construction', ?, ?, ?, ?)",
        [crypto.randomUUID(), project.id, total, body.date, `مواد من المخزن: ${item.name} (${body.qty} ${item.unit})`, movementId],
      );
      await addTransaction(t, {
        date: body.date, type: "expense", amount: total, approved: isFinance(user), createdBy: user.id,
        source: "inventory_issue", refId: movementId, projectId: project.id,
        description: `[INV-ISSUE] صرف ${item.name} لمشروع ${project.name} (${body.qty} ${item.unit} × ${price})`,
      });
    });
    res.status(201).json({ ok: true });
  });

  return router;
}

export async function findProject(t: Executor, id: string, lock = false) {
  const row = await t.get(`SELECT * FROM projects WHERE id = ?${lock ? t.forUpdate : ""}`, [id]);
  if (!row) throw new HttpError(404, "المشروع غير موجود");
  return row;
}

async function findItem(t: Executor, id: string) {
  const row = await t.get(`SELECT * FROM inventory_items WHERE id = ?${t.forUpdate}`, [id]);
  if (!row) throw new HttpError(404, "المادة غير موجودة");
  return row;
}

async function addMovement(
  t: Executor, kind: "in" | "out", itemId: string, qty: number, price: number,
  party: string, when: string, projectId: string | null,
) {
  const id = crypto.randomUUID();
  await t.run(
    `INSERT INTO inventory_movements (id, item_id, kind, qty, unit_price, total, party, date, project_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, itemId, kind, qty, price, round2(qty * price), party, when, projectId],
  );
  return id;
}

async function reverse(t: Executor, row: any) {
  if (row.source === "payroll") {
    await unpayPayslip(t, row.ref_id);
  } else if (row.source === "installment") {
    await t.run("UPDATE project_installments SET paid = 0, paid_at = NULL WHERE id = ?", [row.ref_id]);
  } else if (row.source === "cost") {
    await t.run("DELETE FROM project_costs WHERE id = ?", [row.ref_id]);
  } else if (row.source === "inventory_receipt" || row.source === "inventory_issue") {
    const move = await t.get("SELECT * FROM inventory_movements WHERE id = ?", [row.ref_id]);
    if (!move) return;
    const item = await findItem(t, move.item_id);
    const quantity = round2(Number(item.quantity) + (move.kind === "out" ? 1 : -1) * Number(move.qty));
    if (quantity < 0) throw new HttpError(409, "لا يمكن إلغاء الوارد: تم صرف جزء من الكمية");
    await t.run("UPDATE inventory_items SET quantity = ? WHERE id = ?", [quantity, item.id]);
    await t.run("DELETE FROM project_costs WHERE ref_id = ?", [move.id]);
    await t.run("DELETE FROM inventory_movements WHERE id = ?", [move.id]);
  }
}
