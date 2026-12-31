import crypto from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { requireRole, toUser } from "../lib/auth";
import { getDb } from "../lib/db";
import { HttpError, parse, text } from "../lib/http";
import { password } from "./auth";

const role = z.enum(["manager", "accountant", "employee"]);
const create = z.object({
  username: z.string().trim().min(3).max(60),
  name: text,
  email: z.string().trim().email(),
  role,
  password,
  active: z.boolean().default(true),
});
const update = z.object({
  name: text.optional(),
  email: z.string().trim().email().optional(),
  role: role.optional(),
  active: z.boolean().optional(),
  password: password.optional(),
});

export function usersRouter() {
  const router = Router();
  router.use(requireRole("manager"));

  const publicUser = (row: any) => {
    const { mustChangePassword: _, ...user } = toUser(row);
    return user;
  };

  router.get("/", async (_req, res) => {
    const rows = await (await getDb()).all("SELECT * FROM users ORDER BY created_at DESC, username");
    res.json(rows.map(publicUser));
  });

  router.post("/", async (req, res) => {
    const body = parse(create, req.body);
    const id = crypto.randomUUID();
    const db = await getDb();
    await db.run(
      `INSERT INTO users (id, username, name, email, role, active, password_hash, must_change_password)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      [id, body.username, body.name, body.email, body.role, body.active ? 1 : 0, await bcrypt.hash(body.password, 10)],
    );
    res.status(201).json(publicUser(await db.get("SELECT * FROM users WHERE id = ?", [id])));
  });

  router.put("/:id", async (req, res) => {
    const id = String(req.params.id);
    const body = parse(update, req.body);
    const self = id === res.locals.user.id;
    if (self && (body.active === false || (body.role && body.role !== "manager") || body.password)) {
      throw new HttpError(400, "لا يمكنك تعطيل حسابك أو تغيير دورك؛ وغيّر كلمة مرورك من صفحة حسابي");
    }
    const db = await getDb();
    if (!(await db.get("SELECT 1 AS x FROM users WHERE id = ?", [id]))) {
      throw new HttpError(404, "المستخدم غير موجود");
    }
    const changes: [string, unknown][] = [];
    if (body.name !== undefined) changes.push(["name", body.name]);
    if (body.email !== undefined) changes.push(["email", body.email]);
    if (body.role !== undefined) changes.push(["role", body.role]);
    if (body.active !== undefined) changes.push(["active", body.active ? 1 : 0]);
    if (body.password) {
      changes.push(["password_hash", await bcrypt.hash(body.password, 10)], ["must_change_password", 1]);
    }
    if (changes.length) {
      await db.run(`UPDATE users SET ${changes.map(([c]) => `${c} = ?`).join(", ")} WHERE id = ?`, [
        ...changes.map(([, v]) => v),
        id,
      ]);
    }
    if (body.password || body.active === false) {
      await db.run("DELETE FROM auth_sessions WHERE user_id = ?", [id]);
    }
    res.json(publicUser(await db.get("SELECT * FROM users WHERE id = ?", [id])));
  });

  router.delete("/:id", async (req, res) => {
    const id = String(req.params.id);
    if (id === res.locals.user.id) throw new HttpError(400, "لا يمكنك حذف حسابك");
    const db = await getDb();
    await db.run("DELETE FROM auth_sessions WHERE user_id = ?", [id]);
    if (!(await db.run("DELETE FROM users WHERE id = ?", [id]))) throw new HttpError(404, "المستخدم غير موجود");
    res.status(204).end();
  });

  return router;
}
