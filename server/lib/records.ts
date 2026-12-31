import crypto from "node:crypto";
import type {
  InventoryItem, Installment, Movement, Project, ProjectCost, ProjectSale,
  Transaction, TransSource, TransType,
} from "@shared/accounting";
import type { Executor } from "./db";

const n = (v: unknown) => Number(v ?? 0);
const day = (v: unknown) => String(v ?? "").slice(0, 10);

export const toTransaction = (r: any): Transaction => ({
  id: r.id, date: day(r.date), type: r.type, description: r.description, amount: n(r.amount),
  approved: Boolean(n(r.approved)), source: r.source, projectId: r.project_id, createdBy: r.created_by,
  createdAt: r.created_at, receiptNo: r.receipt_no == null ? null : n(r.receipt_no),
});
export const toItem = (r: any): InventoryItem => ({
  id: r.id, name: r.name, quantity: n(r.quantity), unit: r.unit, min: n(r.min),
  avgCost: n(r.avg_cost), updatedAt: day(r.updated_at),
});
export const toMovement = (r: any): Movement => ({
  id: r.id, itemId: r.item_id, kind: r.kind, qty: n(r.qty), unitPrice: n(r.unit_price),
  total: r.total == null ? n(r.qty) * n(r.unit_price) : n(r.total), party: r.party, date: day(r.date),
});
export const toProject = (r: any): Project => ({
  id: r.id, name: r.name, location: r.location, floors: n(r.floors), units: n(r.units),
  createdAt: day(r.created_at),
});
export function toCost(r: any): ProjectCost {
  let note: string = r.note ?? "";
  let customTypeLabel: string | null = null;
  // Custom labels are stored inside the note column as JSON.
  if (note.startsWith("{")) {
    try {
      const parsed = JSON.parse(note);
      note = parsed.note ?? "";
      customTypeLabel = parsed.customTypeLabel ?? null;
    } catch {
      // a plain note that happens to start with "{"
    }
  }
  return { id: r.id, projectId: r.project_id, type: r.type, customTypeLabel, amount: n(r.amount), date: day(r.date), note };
}
export const toSale = (r: any): ProjectSale => ({
  id: r.id, projectId: r.project_id, unitNo: r.unit_no, buyer: r.buyer, price: n(r.price), date: day(r.date),
  terms: r.terms, area: r.area, paymentMethod: r.payment_method,
  downPayment: r.down_payment == null ? null : n(r.down_payment),
  customerId: r.customer_id, contractNo: r.contract_no == null ? null : n(r.contract_no),
  receiptId: r.receipt_id ?? null,
});
export const toInstallment = (r: any): Installment => ({
  id: r.id, projectId: r.project_id, saleId: r.sale_id, unitNo: r.unit_no ?? "", buyer: r.buyer ?? "",
  amount: n(r.amount), dueDate: day(r.due_date), paid: Boolean(n(r.paid)),
  paidAt: r.paid_at ? day(r.paid_at) : null, receiptId: r.receipt_id ?? null,
});

export async function addTransaction(
  t: Executor,
  input: {
    date: string; type: TransType; description: string; amount: number; approved: boolean;
    source: TransSource; refId?: string; projectId?: string | null; createdBy: string; payMethod?: string;
  },
) {
  const id = crypto.randomUUID();
  // Money received from a buyer gets the next receipt number.
  const receipt = input.source === "sale" || input.source === "installment" ? await nextNumber(t, "receipt") : null;
  await t.run(
    `INSERT INTO transactions (id, date, type, description, amount, approved, source, ref_id, project_id, created_by,
       receipt_no, pay_method)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.date, input.type, input.description, input.amount, input.approved ? 1 : 0, input.source,
      input.refId ?? null, input.projectId ?? null, input.createdBy, receipt, input.payMethod ?? "cash"],
  );
  return toTransaction(await t.get("SELECT * FROM transactions WHERE id = ?", [id]));
}

/** Call inside a transaction: the update locks the counter until commit. */
export async function nextNumber(t: Executor, name: "receipt" | "contract") {
  await t.run("UPDATE counters SET value = value + 1 WHERE name = ?", [name]);
  return Number((await t.get("SELECT value FROM counters WHERE name = ?", [name])).value);
}

export async function findOrCreateCustomer(t: Executor, name: string, phone = "") {
  const clean = name.trim();
  const found = await t.get("SELECT id FROM customers WHERE LOWER(name) = LOWER(?) ORDER BY created_at LIMIT 1", [clean]);
  if (found) return String(found.id);
  const id = crypto.randomUUID();
  await t.run("INSERT INTO customers (id, name, phone) VALUES (?, ?, ?)", [id, clean, phone]);
  return id;
}
