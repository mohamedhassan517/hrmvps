import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../server/index";
import { closeDb, getDb } from "../server/lib/db";
import { payAmounts } from "@shared/hr";

let base = "";
let server: ReturnType<ReturnType<typeof createServer>["listen"]>;
let token = "";

async function call(method: string, url: string, body?: unknown, auth = token) {
  const res = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const get = async (url: string) => (await call("GET", url)).body;

async function signIn(username: string, password: string, next: string) {
  const first = await call("POST", "/api/auth/login", { username, password }, "");
  if (!first.body.user.mustChangePassword) return first.body.token as string;
  return (await call("POST", "/api/auth/password", { currentPassword: password, newPassword: next }, first.body.token))
    .body.token as string;
}

beforeAll(async () => {
  process.env.LOCAL_DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "erp-"));
  process.env.ADMIN_PASSWORD = "first-password";
  const db = await getDb();
  // The MySQL run shares one database with the other test file.
  await db.run("UPDATE users SET password_hash = ?, must_change_password = 1 WHERE username = 'root'", [
    (await import("bcryptjs")).default.hashSync("first-password", 4),
  ]);
  server = createServer().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  token = await signIn("root", "first-password", "manager-pass-1");
});
afterAll(async () => {
  server.close();
  await closeDb();
});

const tag = Date.now().toString(36);

describe("units, customers, contracts", () => {
  let project = "";
  let customer = "";

  it("builds units and respects the project size", async () => {
    project = (await call("POST", "/api/projects", { name: `P-${tag}`, location: "L", floors: 2, units: 5 })).body.id;
    expect((await call("POST", `/api/projects/${project}/units`, { floors: 2, perFloor: 2, price: 1000 })).body.added).toBe(4);
    expect((await call("POST", `/api/projects/${project}/units`, { floors: 3, perFloor: 2 })).status).toBe(409);
  });

  it("keeps a reserved unit for its customer", async () => {
    customer = (await call("POST", "/api/sales/customers", { name: `Ali ${tag}`, phone: "0100" })).body.id;
    const units = (await get(`/api/projects/${project}`)).units;
    expect((await call("PUT", `/api/projects/${project}/units/${units[0].id}`, { price: 1000, customerId: customer })).status).toBe(200);
    const other = await call("POST", `/api/projects/${project}/sales`, { unitNo: "101", buyer: `Omar ${tag}`, price: 1000, date: "2026-12-01" });
    expect(other.status).toBe(409);
    const sold = await call("POST", `/api/projects/${project}/sales`, {
      unitNo: "101", customerId: customer, price: 1000, date: "2026-12-01", payMethod: "cheque",
      plan: { downPayment: 400, monthlyAmount: 300, months: 2, firstDueDate: "2026-11-01" },
    });
    expect(sold.status).toBe(201);
    expect(sold.body.contractNo).toBeGreaterThan(0);
    expect((await get(`/api/projects/${project}`)).units[0].status).toBe("sold");
  });

  it("numbers receipts and fills the contract", async () => {
    let view = await get(`/api/projects/${project}`);
    const down = await get(`/api/sales/receipts/${view.sales[0].receiptId}`);
    expect([down.amount, down.payMethod, down.unitNo]).toEqual([400, "cheque", "101"]);
    await call("POST", `/api/installments/${view.installments[0].id}/pay`, {});
    view = await get(`/api/projects/${project}`);
    const next = await get(`/api/sales/receipts/${view.installments[0].receiptId}`);
    expect(next.receiptNo).toBe(down.receiptNo + 1);
    const contract = await get(`/api/sales/sales/${view.sales[0].id}/contract`);
    expect(contract.customer.phone).toBe("0100");
    expect(contract.installments).toHaveLength(2);
  });

  it("shows history, collections and profit", async () => {
    const history = await get(`/api/sales/customers/${customer}`);
    expect(history.sales[0].paid).toBe(700);
    expect(history.payments).toHaveLength(2);
    const due = (await get("/api/sales/collections")).find((r: any) => r.projectId === project);
    expect(due.daysLate).toBeGreaterThan(0);
    await call("POST", `/api/sales/collections/${due.id}/notes`, { note: "called" });
    expect((await get("/api/sales/collections")).find((r: any) => r.id === due.id).lastNote).toBe("called");
    await call("POST", `/api/projects/${project}/costs`, { type: "construction", amount: 250, date: "2026-12-01" });
    await call("POST", "/api/accounting/transactions", { date: "2026-12-01", type: "expense", amount: 50, description: "x", projectId: project });
    const profit = (await get("/api/sales/profit")).find((r: any) => r.id === project);
    expect(profit).toMatchObject({ salesValue: 1000, collected: 700, outstanding: 300, cost: 300, unsoldValue: 3000 });
    expect((await call("DELETE", `/api/sales/customers/${customer}`)).status).toBe(409);
  });
});

describe("HR and salaries", () => {
  let id = "";

  it("calculates pay", () => {
    expect(payAmounts({ baseSalary: 2700, allowances: 300, absentDays: 2, bonus: 100, deduction: 50, advanceDeduction: 9999 }))
      .toEqual({ absenceDeduction: 200, earned: 2850, advanceDeduction: 2850, net: 0 });
  });

  it("applies absences, unpaid leave and advances once", async () => {
    id = (await call("POST", "/api/hr/employees",
      { name: `Mona ${tag}`, hireDate: "2026-01-01", baseSalary: 3000, annualLeave: 2 })).body.id;
    await call("PUT", "/api/hr/attendance", { date: "2026-12-02", records: [{ employeeId: id, status: "absent" }] });
    await call("PUT", "/api/hr/attendance", { date: "2026-12-03", records: [{ employeeId: id, status: "half" }] });
    const leave = (type: string, from: string, to: string) => call("POST", "/api/hr/leaves", { employeeId: id, type, from, to });
    expect((await leave("unpaid", "2026-12-02", "2026-12-02")).status).toBe(201);
    expect((await leave("annual", "2026-12-07", "2026-12-09")).status).toBe(409);
    await call("POST", "/api/hr/advances", { employeeId: id, amount: 500, date: "2026-12-05" });

    const slips = (await call("POST", "/api/hr/payroll", { month: "2026-12" })).body;
    const slip = slips.find((s: any) => s.employeeId === id);
    expect(slip).toMatchObject({ absentDays: 1.5, absenceDeduction: 150, advanceDeduction: 500, net: 2350 });

    expect((await call("POST", `/api/hr/payroll/${slip.id}/pay`)).status).toBe(200);
    expect((await call("POST", `/api/hr/payroll/${slip.id}/pay`)).status).toBe(409);
    const entry = (await get("/api/accounting/snapshot")).transactions.filter((t: any) => t.description.includes(`Mona ${tag}`));
    expect(entry).toMatchObject([{ type: "salaries", amount: 2850 }]);
    expect((await get("/api/hr/employees")).find((e: any) => e.id === id).openAdvance).toBe(0);

    // Deleting the accounting entry makes the salary unpaid and returns the advance.
    expect((await call("DELETE", `/api/accounting/transactions/${entry[0].id}`)).status).toBe(204);
    expect((await get("/api/hr/employees")).find((e: any) => e.id === id).openAdvance).toBe(500);
    expect((await get("/api/hr/payroll?month=2026-12")).find((s: any) => s.id === slip.id).paidAt).toBeNull();
  });

  it("is closed to employees", async () => {
    await call("POST", "/api/users",
      { username: `u${tag}`, name: "U", email: "u@example.com", role: "employee", password: "employee-pass" });
    const other = await signIn(`u${tag}`, "employee-pass", "employee-pass-2");
    for (const url of ["/api/hr/employees", "/api/sales/customers", "/api/sales/profit"]) {
      expect((await call("GET", url, undefined, other)).status).toBe(403);
    }
  });
});
