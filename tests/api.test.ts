import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../server/index";
import { closeDb, getDb } from "../server/lib/db";
import { addMonthsISO, totals } from "@shared/finance";

let base = "";
let server: ReturnType<ReturnType<typeof createServer>["listen"]>;
let manager = "";
let employee = "";

async function call(method: string, url: string, body?: unknown, token = manager) {
  const res = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const login = (username: string, password: string) => call("POST", "/api/auth/login", { username, password }, "");
const snapshot = async () => (await call("GET", "/api/accounting/snapshot")).body;
const day = "2026-12-01";

beforeAll(async () => {
  // Runs on MySQL when MYSQL_HOST is set, otherwise on a throwaway SQLite file.
  process.env.LOCAL_DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "erp-"));
  process.env.ADMIN_PASSWORD = "first-password";
  await getDb();
  server = createServer().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.close();
  await closeDb();
});

describe("access", () => {
  it("forces a password change before anything else", async () => {
    const first = await login("root", "first-password");
    expect(first.body.user.mustChangePassword).toBe(true);
    expect((await call("GET", "/api/accounting/snapshot", undefined, first.body.token)).status).toBe(403);
    const changed = await call("POST", "/api/auth/password",
      { currentPassword: "first-password", newPassword: "manager-pass-1" }, first.body.token);
    expect(changed.status).toBe(200);
    manager = changed.body.token;
    expect((await call("GET", "/api/auth/me", undefined, first.body.token)).status).toBe(401);
  });

  it("rejects requests without a session, including tokens in the URL", async () => {
    expect((await call("GET", "/api/accounting/snapshot", undefined, "")).status).toBe(401);
    expect((await call("GET", `/api/auth/me?token=${manager}`, undefined, "")).status).toBe(401);
  });

  it("hides finance data from employees", async () => {
    const made = await call("POST", "/api/users",
      { username: "emp", name: "Emp", email: "e@example.com", role: "employee", password: "employee-pass" });
    expect(made.status).toBe(201);
    const first = await login("emp", "employee-pass");
    employee = (await call("POST", "/api/auth/password",
      { currentPassword: "employee-pass", newPassword: "employee-pass-2" }, first.body.token)).body.token;
    await call("POST", "/api/accounting/transactions", { date: day, type: "revenue", description: "private", amount: 9 });
    const view = (await call("GET", "/api/accounting/snapshot", undefined, employee)).body;
    expect(view.transactions).toEqual([]);
    expect(view.sales).toEqual([]);
    expect((await call("GET", "/api/users", undefined, employee)).status).toBe(403);
  });

  it("locks login after repeated failures", async () => {
    for (let i = 0; i < 5; i++) expect((await login("nobody", "x")).status).toBe(401);
    expect((await login("nobody", "x")).status).toBe(429);
  });
});

describe("money and stock", () => {
  it("keeps salaries as salaries and ignores pending entries in totals", async () => {
    const before = totals((await snapshot()).transactions);
    const pay = await call("POST", "/api/accounting/transactions", { date: day, type: "salaries", description: "pay", amount: 100 });
    expect(pay.body.type).toBe("salaries");
    await call("POST", "/api/accounting/transactions", { date: day, type: "expense", description: "waiting", amount: 55 }, employee);
    const after = totals((await snapshot()).transactions);
    expect(after.expenses - before.expenses).toBe(100);
    expect(after.salaries - before.salaries).toBe(100);
  });

  it("never issues more than the stock, and counts material cost once", async () => {
    const item = (await call("POST", "/api/accounting/inventory/items", { name: "steel", unit: "t", quantity: 0, min: 1 })).body;
    const project = (await call("POST", "/api/projects", { name: "Tower", location: "Cairo", floors: 2, units: 2 })).body;
    const before = totals((await snapshot()).transactions);
    await call("POST", "/api/accounting/inventory/receipt", { itemId: item.id, qty: 5, unitPrice: 10, supplier: "s", date: day });
    const tooMuch = await call("POST", "/api/accounting/inventory/issue", { itemId: item.id, qty: 50, projectId: project.id, date: day });
    expect(tooMuch.status).toBe(409);
    const ok = await call("POST", "/api/accounting/inventory/issue", { itemId: item.id, qty: 2, projectId: project.id, date: day });
    expect(ok.status).toBe(201);
    let now = await snapshot();
    expect(totals(now.transactions).expenses - before.expenses).toBe(20);
    expect(now.items.find((i: any) => i.id === item.id).quantity).toBe(3);
    expect((await call("GET", `/api/projects/${project.id}`)).body.costs[0].amount).toBe(20);

    // Deleting the entry gives the stock back and removes the project cost.
    const entry = now.transactions.find((t: any) => t.source === "inventory_issue");
    expect((await call("DELETE", `/api/accounting/transactions/${entry.id}`)).status).toBe(204);
    now = await snapshot();
    expect(now.items.find((i: any) => i.id === item.id).quantity).toBe(5);
    expect((await call("GET", `/api/projects/${project.id}`)).body.costs).toEqual([]);
  });

  it("sells a unit once, pays an installment once and cleans up exactly one sale", async () => {
    const project = (await call("POST", "/api/projects", { name: "Plaza", location: "Giza", floors: 9, units: 20 })).body;
    const sell = (unitNo: string, extra = {}) =>
      call("POST", `/api/projects/${project.id}/sales`, { unitNo, buyer: "a", price: 1000, date: day, ...extra });
    const plan = { downPayment: 0, monthlyAmount: 500, months: 2, firstDueDate: "2027-01-31" };
    const one = await sell("1", { plan });
    expect(one.status).toBe(201);
    expect((await sell("10")).status).toBe(201);
    expect((await sell("1")).status).toBe(409);
    const race = await Promise.all([sell("7"), sell("7")]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);

    const details = (await call("GET", `/api/projects/${project.id}`)).body;
    expect(details.installments.map((i: any) => i.dueDate)).toEqual(["2027-01-31", "2027-02-28"]);
    const id = details.installments[0].id;
    const clicks = await Promise.all([1, 2].map(() => call("POST", `/api/installments/${id}/pay`, {})));
    expect(clicks.map((r) => r.status).sort()).toEqual([200, 409]);

    const revenue = async () => (await snapshot()).transactions.filter((t: any) => t.projectId === project.id && t.type === "revenue").length;
    expect(await revenue()).toBe(3); // units 10 and 7, plus one installment
    expect((await call("DELETE", `/api/projects/${project.id}`)).status).toBe(409);
    expect((await call("DELETE", `/api/projects/${project.id}/sales/${one.body.id}`)).status).toBe(204);
    expect(await revenue()).toBe(2); // unit 10 is not touched when unit 1 is deleted
  });

  it("rejects bad input", async () => {
    const bad = await call("POST", "/api/accounting/transactions", { date: "2026-02-30", type: "revenue", description: "x", amount: -1 });
    expect(bad.status).toBe(400);
  });

  it("clamps month ends", () => {
    expect(addMonthsISO("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonthsISO("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsISO("2027-01-31", 2)).toBe("2027-03-31");
  });
});
