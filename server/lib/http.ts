import type { ErrorRequestHandler } from "express";
import { z } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const cents = (n: number) => Math.round(n * 100) / 100;
export const money = z.coerce.number().min(0.01).max(9_999_999_999).transform(cents);
export const amountOrZero = z.coerce.number().min(0).max(9_999_999_999).transform(cents);
export const text = z.string().trim().min(1).max(191);
export const longText = z.string().trim().max(2000);
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  });

export function parse<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new HttpError(400, `بيانات غير صحيحة: ${fields}`);
  }
  return result.data;
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error?.code === "ER_DUP_ENTRY" || error?.code === "SQLITE_CONSTRAINT_UNIQUE") {
    res.status(409).json({ error: "السجل موجود بالفعل" });
    return;
  }
  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ error: "طلب غير صالح" });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "حدث خطأ في الخادم" });
};
