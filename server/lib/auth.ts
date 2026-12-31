import crypto from "node:crypto";
import type { Request, RequestHandler } from "express";
import type { Role, SessionUser } from "@shared/api";
import { getDb } from "./db";
import { HttpError } from "./http";

const hash = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

export function toUser(row: any): SessionUser {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    email: row.email,
    role: row.role,
    active: Boolean(Number(row.active)),
    mustChangePassword: Boolean(Number(row.must_change_password)),
  };
}

export async function createSession(userId: string) {
  const db = await getDb();
  const token = crypto.randomBytes(32).toString("base64url");
  const hours = Number(process.env.SESSION_HOURS) || 12;
  await db.run("DELETE FROM auth_sessions WHERE expires_at < ?", [Date.now()]);
  await db.run("INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", [
    hash(token),
    userId,
    Date.now() + hours * 3_600_000,
  ]);
  return token;
}

const bearer = (req: Request) => req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];

export async function endSession(req: Request) {
  const token = bearer(req);
  if (token) await (await getDb()).run("DELETE FROM auth_sessions WHERE token_hash = ?", [hash(token)]);
}

/** Loads the signed-in user into res.locals.user. */
export const authenticate: RequestHandler = async (req, res, next) => {
  const token = bearer(req);
  const row = token
    ? await (await getDb()).get(
        `SELECT u.* FROM auth_sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
        [hash(token), Date.now()],
      )
    : undefined;
  if (!row) throw new HttpError(401, "انتهت الجلسة، سجل الدخول من جديد");
  res.locals.user = toUser(row);
  next();
};

export const requirePasswordChanged: RequestHandler = (_req, res, next) => {
  if (res.locals.user.mustChangePassword) throw new HttpError(403, "يجب تغيير كلمة المرور أولاً");
  next();
};

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (_req, res, next) => {
    if (!roles.includes(res.locals.user.role)) throw new HttpError(403, "غير مصرح لك بهذا الإجراء");
    next();
  };
