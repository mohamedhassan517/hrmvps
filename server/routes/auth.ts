import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { authenticate, createSession, endSession, toUser } from "../lib/auth";
import { getDb } from "../lib/db";
import { HttpError, parse } from "../lib/http";

export const password = z.string().min(8).max(72);

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60_000;

export function authRouter() {
  const router = Router();
  const failures = new Map<string, { count: number; until: number }>();

  router.post("/login", async (req, res) => {
    const body = parse(z.object({ username: z.string().trim().min(1), password: z.string().min(1) }), req.body);
    const key = `${req.ip}|${body.username.toLowerCase()}`;
    const record = failures.get(key);
    if (record && record.until > Date.now() && record.count >= MAX_FAILURES) {
      throw new HttpError(429, "محاولات كثيرة، حاول بعد 15 دقيقة");
    }
    const row = await (await getDb()).get("SELECT * FROM users WHERE username = ?", [body.username]);
    const ok = row && Number(row.active) && (await bcrypt.compare(body.password, row.password_hash));
    if (!ok) {
      const count = record && record.until > Date.now() ? record.count + 1 : 1;
      if (failures.size > 10_000) failures.clear();
      failures.set(key, { count, until: Date.now() + WINDOW_MS });
      throw new HttpError(401, "اسم المستخدم أو كلمة المرور غير صحيحة");
    }
    failures.delete(key);
    res.json({ token: await createSession(row.id), user: toUser(row) });
  });

  router.get("/me", authenticate, (_req, res) => void res.json({ user: res.locals.user }));

  router.post("/logout", async (req, res) => {
    await endSession(req);
    res.status(204).end();
  });

  router.post("/password", authenticate, async (req, res) => {
    const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: password }), req.body);
    const db = await getDb();
    const row = await db.get("SELECT password_hash FROM users WHERE id = ?", [res.locals.user.id]);
    if (!(await bcrypt.compare(body.currentPassword, row.password_hash))) {
      throw new HttpError(400, "كلمة المرور الحالية غير صحيحة");
    }
    if (body.newPassword === body.currentPassword || body.newPassword === "password123") {
      throw new HttpError(400, "اختر كلمة مرور جديدة ومختلفة");
    }
    await db.run("UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?", [
      await bcrypt.hash(body.newPassword, 10),
      res.locals.user.id,
    ]);
    // Sign out every other device.
    await db.run("DELETE FROM auth_sessions WHERE user_id = ?", [res.locals.user.id]);
    res.json({ token: await createSession(res.locals.user.id) });
  });

  return router;
}
