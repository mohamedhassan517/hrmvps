import crypto from "node:crypto";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import Database from "better-sqlite3";
import type { Db, Executor } from "./db";
import { sqlitePath } from "./db";
import { findOrCreateCustomer, nextNumber } from "./records";

/** Creates missing tables and upgrades databases made by earlier versions. */
export async function migrate(db: Db) {
  const my = db.dialect === "mysql";
  const ID = my ? "VARCHAR(36)" : "TEXT";
  const STR = my ? "VARCHAR(191)" : "TEXT";
  const MONEY = my ? "DECIMAL(14,2)" : "REAL";
  const DATE = my ? "DATE" : "TEXT";
  const NOW = my
    ? "DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"
    : "TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP";
  const TAIL = my ? " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4" : "";

  const hasTable = async (name: string) =>
    Boolean(
      await db.get(
        my
          ? "SELECT 1 AS x FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?"
          : "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?",
        [name],
      ),
    );

  if (my) await refuseEmptyMysqlOverExistingSqlite(db, hasTable);

  // Keep a copy of an existing SQLite database before the first upgrade.
  if (!my && (await hasTable("users")) && !(await hasTable("employees"))) {
    const backup = `${sqlitePath()}.backup-${Date.now()}`;
    await db.run("VACUUM INTO ?", [backup]);
    console.log(`[db] backup written to ${backup}`);
  }

  const table = (name: string, columns: string) =>
    db.run(`CREATE TABLE IF NOT EXISTS ${name} (${columns})${TAIL}`);

  // Order matters: referenced tables first.
  await table("users", `id ${ID} PRIMARY KEY, username ${STR} NOT NULL UNIQUE, name ${STR} NOT NULL,
    email ${STR} NOT NULL, role VARCHAR(20) NOT NULL, active INTEGER NOT NULL DEFAULT 1,
    password_hash ${STR} NOT NULL, created_at ${NOW}`);
  await table("projects", `id ${ID} PRIMARY KEY, name ${STR} NOT NULL, location ${STR} NOT NULL,
    floors INTEGER NOT NULL DEFAULT 0, units INTEGER NOT NULL DEFAULT 0, created_at ${NOW}`);
  await table("transactions", `id ${ID} PRIMARY KEY, date ${DATE} NOT NULL, type VARCHAR(20) NOT NULL,
    description TEXT NOT NULL, amount ${MONEY} NOT NULL, approved INTEGER NOT NULL DEFAULT 0,
    project_id ${ID} NULL, created_by ${ID} NULL, created_at ${NOW}`);
  await table("inventory_items", `id ${ID} PRIMARY KEY, name ${STR} NOT NULL, quantity ${MONEY} NOT NULL DEFAULT 0,
    unit VARCHAR(64) NOT NULL, min ${MONEY} NOT NULL DEFAULT 0, updated_at ${NOW}`);
  await table("inventory_movements", `id ${ID} PRIMARY KEY, item_id ${ID} NOT NULL, kind VARCHAR(10) NOT NULL,
    qty ${MONEY} NOT NULL, unit_price ${MONEY} NOT NULL, total ${MONEY} NULL, party ${STR} NOT NULL,
    date ${DATE} NOT NULL, created_at ${NOW}`);
  await table("project_costs", `id ${ID} PRIMARY KEY, project_id ${ID} NOT NULL, type VARCHAR(30) NOT NULL,
    amount ${MONEY} NOT NULL, date ${DATE} NOT NULL, note TEXT NULL, created_at ${NOW}`);
  await table("project_sales", `id ${ID} PRIMARY KEY, project_id ${ID} NOT NULL, unit_no ${STR} NOT NULL,
    buyer ${STR} NOT NULL, price ${MONEY} NOT NULL, date ${DATE} NOT NULL, terms TEXT NULL,
    area ${STR} NULL, payment_method ${STR} NULL, down_payment ${MONEY} NULL, created_at ${NOW}`);
  await table("project_installments", `id ${ID} PRIMARY KEY, project_id ${ID} NOT NULL, sale_id ${ID} NOT NULL,
    unit_no ${STR} NULL, buyer ${STR} NULL, amount ${MONEY} NOT NULL, due_date ${DATE} NOT NULL,
    paid INTEGER NOT NULL DEFAULT 0, paid_at ${DATE} NULL`);
  // Databases made from db.sql use another collation, and joined id columns must match.
  const userId = my
    ? await db.get(
        `SELECT collation_name AS c FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'id'`,
      )
    : undefined;
  await table("auth_sessions", `token_hash VARCHAR(64) PRIMARY KEY,
    user_id ${userId ? `${ID} COLLATE ${userId.c}` : ID} NOT NULL, expires_at BIGINT NOT NULL`);

  const columns = async (name: string): Promise<string[]> => {
    const rows = await db.all(
      my
        ? "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?"
        : "SELECT name FROM pragma_table_info(?)",
      [name],
    );
    return rows.map((r) => String(r.name).toLowerCase());
  };
  const addColumn = async (name: string, column: string, type: string) => {
    if ((await columns(name)).includes(column)) return false;
    await db.run(`ALTER TABLE ${name} ADD COLUMN ${column} ${type}`);
    return true;
  };

  await addColumn("users", "must_change_password", "INTEGER NOT NULL DEFAULT 0");
  await addColumn("transactions", "project_id", `${ID} NULL`);
  await addColumn("project_sales", "down_payment", `${MONEY} NULL`);

  // Old schemas only allowed 'revenue' and 'expense', so salaries could not be saved.
  if (my) {
    await db.run("ALTER TABLE transactions MODIFY type VARCHAR(20) NOT NULL");
  } else {
    const def = await db.get("SELECT sql FROM sqlite_master WHERE name = 'transactions'");
    if (/CHECK\s*\(\s*type/i.test(def.sql)) await rebuildSqliteTransactions(db);
  }

  if (await addColumn("transactions", "source", "VARCHAR(30) NOT NULL DEFAULT 'manual'")) {
    for (const [source, pattern] of [
      ["inventory_receipt", "[INV-RECEIPT]%"],
      ["inventory_issue", "[INV-ISSUE]%"],
      ["cost", "تكلفة %لمشروع %"],
      ["sale", "بيع وحدة %"],
      ["sale", "بيع بالتقسيط%"],
      ["installment", "سداد قسط وحدة %"],
    ]) {
      await db.run("UPDATE transactions SET source = ? WHERE description LIKE ?", [source, pattern]);
    }
  }
  await addColumn("transactions", "ref_id", `${ID} NULL`);
  await addColumn("inventory_movements", "project_id", `${ID} NULL`);
  await addColumn("project_costs", "ref_id", `${ID} NULL`);

  if (await addColumn("inventory_items", "avg_cost", `${MONEY} NOT NULL DEFAULT 0`)) {
    await db.run(`UPDATE inventory_items SET avg_cost = COALESCE((
      SELECT ROUND(SUM(qty * unit_price) / SUM(qty), 2) FROM inventory_movements
      WHERE item_id = inventory_items.id AND kind = 'in'), 0)`);
  }

  try {
    await db.run(
      `CREATE UNIQUE INDEX ${my ? "" : "IF NOT EXISTS "}uq_sales_unit ON project_sales (project_id, unit_no)`,
    );
  } catch (error: any) {
    if (error.code !== "ER_DUP_KEYNAME") {
      console.warn("[db] some units are already sold twice; please review project sales:", error.message);
    }
  }

  await addSalesAndHrTables(db, { table, addColumn, STR, MONEY, DATE, NOW });
  await secureAdminAccount(db);
}

async function addSalesAndHrTables(
  db: Db,
  h: {
    table: (name: string, columns: string) => Promise<number>;
    addColumn: (name: string, column: string, type: string) => Promise<boolean>;
    STR: string; MONEY: string; DATE: string; NOW: string;
  },
) {
  const { table, addColumn, STR, MONEY, DATE, NOW } = h;
  // New id columns copy the existing collation, otherwise joins fail on db.sql databases.
  let ID = "TEXT";
  if (db.dialect === "mysql") {
    const row = await db.get(
      `SELECT collation_name AS c FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'id'`,
    );
    ID = `VARCHAR(36) COLLATE ${row.c}`;
  }

  await table("counters", `name VARCHAR(20) PRIMARY KEY, value INTEGER NOT NULL`);
  await table("settings", `name VARCHAR(40) PRIMARY KEY, value TEXT NOT NULL`);
  await table("customers", `id ${ID} PRIMARY KEY, name ${STR} NOT NULL, phone ${STR} NOT NULL DEFAULT '',
    national_id ${STR} NOT NULL DEFAULT '', address ${STR} NOT NULL DEFAULT '', notes TEXT NULL, created_at ${NOW}`);
  await table("units", `id ${ID} PRIMARY KEY, project_id ${ID} NOT NULL, unit_no ${STR} NOT NULL,
    floor INTEGER NULL, area ${MONEY} NULL, price ${MONEY} NULL, notes TEXT NULL,
    reserved_for ${ID} NULL, created_at ${NOW}, UNIQUE (project_id, unit_no)`);
  await table("followups", `id ${ID} PRIMARY KEY, installment_id ${ID} NOT NULL, note TEXT NOT NULL,
    date ${DATE} NOT NULL, created_at ${NOW}`);
  await table("employees", `id ${ID} PRIMARY KEY, name ${STR} NOT NULL, phone ${STR} NOT NULL DEFAULT '',
    job_title ${STR} NOT NULL DEFAULT '', department ${STR} NOT NULL DEFAULT '', hire_date ${DATE} NOT NULL,
    base_salary ${MONEY} NOT NULL, allowances ${MONEY} NOT NULL DEFAULT 0, annual_leave INTEGER NOT NULL DEFAULT 21,
    active INTEGER NOT NULL DEFAULT 1, created_at ${NOW}`);
  await table("attendance", `employee_id ${ID} NOT NULL, date ${DATE} NOT NULL, status VARCHAR(10) NOT NULL,
    PRIMARY KEY (employee_id, date)`);
  await table("leaves", `id ${ID} PRIMARY KEY, employee_id ${ID} NOT NULL, type VARCHAR(10) NOT NULL,
    from_date ${DATE} NOT NULL, to_date ${DATE} NOT NULL, note TEXT NULL, created_at ${NOW}`);
  await table("advances", `id ${ID} PRIMARY KEY, employee_id ${ID} NOT NULL, date ${DATE} NOT NULL,
    amount ${MONEY} NOT NULL, repaid ${MONEY} NOT NULL DEFAULT 0, note TEXT NULL, created_at ${NOW}`);
  await table("payroll", `id ${ID} PRIMARY KEY, month VARCHAR(7) NOT NULL, employee_id ${ID} NOT NULL,
    base_salary ${MONEY} NOT NULL, allowances ${MONEY} NOT NULL, absent_days ${MONEY} NOT NULL,
    bonus ${MONEY} NOT NULL DEFAULT 0, deduction ${MONEY} NOT NULL DEFAULT 0,
    advance_deduction ${MONEY} NOT NULL DEFAULT 0, advance_alloc TEXT NULL, paid_at ${DATE} NULL,
    created_at ${NOW}, UNIQUE (month, employee_id)`);

  await addColumn("project_sales", "customer_id", `${ID} NULL`);
  await addColumn("project_sales", "contract_no", "INTEGER NULL");
  await addColumn("transactions", "receipt_no", "INTEGER NULL");
  await addColumn("transactions", "pay_method", "VARCHAR(10) NOT NULL DEFAULT 'cash'");

  for (const name of ["receipt", "contract"]) {
    if (!(await db.get("SELECT 1 AS x FROM counters WHERE name = ?", [name]))) {
      await db.run("INSERT INTO counters (name, value) VALUES (?, 0)", [name]);
    }
  }
  await db.tx(linkOldSales);
}

/** Gives sales from earlier versions a customer, a unit and numbers. Safe to run again. */
async function linkOldSales(t: Executor) {
  const sales = await t.all("SELECT * FROM project_sales WHERE customer_id IS NULL ORDER BY date, created_at");
  for (const sale of sales) {
    const customerId = await findOrCreateCustomer(t, String(sale.buyer));
    await t.run("UPDATE project_sales SET customer_id = ?, contract_no = ? WHERE id = ?", [
      customerId, await nextNumber(t, "contract"), sale.id,
    ]);
    const unit = await t.get("SELECT id FROM units WHERE project_id = ? AND LOWER(unit_no) = LOWER(?)", [
      sale.project_id, sale.unit_no,
    ]);
    if (!unit) {
      await t.run("INSERT INTO units (id, project_id, unit_no, price) VALUES (?, ?, ?, ?)", [
        crypto.randomUUID(), sale.project_id, sale.unit_no, sale.price,
      ]);
    }
  }
  const unnumbered = await t.all(
    `SELECT id FROM transactions WHERE receipt_no IS NULL AND source IN ('sale', 'installment')
     ORDER BY date, created_at`,
  );
  for (const row of unnumbered) {
    await t.run("UPDATE transactions SET receipt_no = ? WHERE id = ?", [await nextNumber(t, "receipt"), row.id]);
  }
}

async function rebuildSqliteTransactions(db: Db) {
  await db.run("PRAGMA foreign_keys = OFF");
  await db.tx(async (t) => {
    await t.run(`CREATE TABLE transactions_new (id TEXT PRIMARY KEY, date TEXT NOT NULL, type TEXT NOT NULL,
      description TEXT NOT NULL, amount REAL NOT NULL, approved INTEGER NOT NULL DEFAULT 0,
      project_id TEXT NULL, created_by TEXT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    await t.run(`INSERT INTO transactions_new SELECT id, date, type, description, amount, approved,
      project_id, created_by, created_at FROM transactions`);
    await t.run("DROP TABLE transactions");
    await t.run("ALTER TABLE transactions_new RENAME TO transactions");
  });
  await db.run("PRAGMA foreign_keys = ON");
}

/** New installs get a random password; accounts still on "password123" must change it. */
async function secureAdminAccount(db: Db) {
  const any = await db.get("SELECT 1 AS x FROM users LIMIT 1");
  if (!any) {
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString("base64url");
    await db.run(
      `INSERT INTO users (id, username, name, email, role, active, password_hash, must_change_password)
       VALUES (?, 'root', 'Manager', 'admin@example.com', 'manager', 1, ?, 1)`,
      [crypto.randomUUID(), await bcrypt.hash(password, 10)],
    );
    if (!process.env.ADMIN_PASSWORD) {
      console.log(`[setup] first login: username "root", password "${password}"`);
    }
    return;
  }
  const root = await db.get("SELECT id, password_hash FROM users WHERE username = 'root'");
  if (root && (await bcrypt.compare("password123", root.password_hash))) {
    await db.run("UPDATE users SET must_change_password = 1 WHERE id = ?", [root.id]);
  }
}

/**
 * The previous version silently used SQLite when MySQL setup failed. Switching such an
 * install to an empty MySQL would make its records seem to disappear.
 */
async function refuseEmptyMysqlOverExistingSqlite(
  db: Db,
  hasTable: (name: string) => Promise<boolean>,
) {
  if (process.env.ALLOW_EMPTY_MYSQL === "true" || !fs.existsSync(sqlitePath())) return;
  const business = ["transactions", "projects", "inventory_items"];
  for (const name of business) {
    if ((await hasTable(name)) && (await db.get(`SELECT 1 AS x FROM ${name} LIMIT 1`))) return;
  }
  const local = new Database(sqlitePath(), { readonly: true });
  let found = false;
  try {
    found = business.some((name) => {
      try {
        return Boolean(local.prepare(`SELECT 1 FROM ${name} LIMIT 1`).get());
      } catch {
        return false;
      }
    });
  } finally {
    local.close();
  }
  if (found) {
    throw new Error(
      `MySQL is empty but ${sqlitePath()} holds records. Remove MYSQL_HOST from .env to keep using ` +
        "SQLite, or set ALLOW_EMPTY_MYSQL=true to start fresh on MySQL.",
    );
  }
}
