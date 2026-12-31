import type { Role } from "@shared/api";
import type { TransType } from "@shared/accounting";

// The left-to-right mark keeps the minus sign on the correct side inside Arabic text.
export const num = (n: number) =>
  (n < 0 ? "\u200E" : "") + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const egp = (n: number) => `${num(n)} ج.م`;

export const typeLabel: Record<TransType, string> = { revenue: "إيراد", expense: "مصروف", salaries: "مرتبات" };
export const roleLabel: Record<Role, string> = { manager: "مدير", accountant: "محاسب", employee: "موظف" };
export const payLabel = { cash: "نقدي", cheque: "شيك", transfer: "تحويل بنكي" };
export const unitStatusLabel = { available: "متاحة", reserved: "محجوزة", sold: "مباعة" };
export const attendanceLabel = { present: "حاضر", late: "متأخر", half: "نصف يوم", absent: "غائب" };
export const leaveLabel = { annual: "سنوية", sick: "مرضية", unpaid: "بدون مرتب" };
export const costLabel = { construction: "إنشاء", operation: "تشغيل", expense: "مصروفات", other: "أخرى" };

/** Hides the internal tags stored at the start of inventory entries. */
export const describe = (text: string) => text.replace(/^\[INV-(RECEIPT|ISSUE)\]\s*/, "");
