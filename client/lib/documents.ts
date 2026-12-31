import type { ContractData, ReceiptData } from "@shared/sales";
import { toast } from "sonner";
import { api } from "./api";
import { printDocument } from "./export";
import { describe, egp, payLabel } from "./format";

const company = (s: ContractData["settings"]) => [s.companyName, s.companyAddress, s.companyPhone];
const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : "تعذر الطباعة");

export async function printReceipt(id: string) {
  try {
    const r = await api<ReceiptData>(`/api/sales/receipts/${id}`);
    printDocument(`إيصال استلام نقدية رقم ${r.receiptNo ?? "-"}`, company(r.settings), [{
      lines: [
        `التاريخ: ${r.date}`,
        `استلمنا من السيد/ة: ${r.customerName ?? "-"}`,
        `مبلغ وقدره: ${egp(r.amount)}`,
        `طريقة الدفع: ${payLabel[r.payMethod]}`,
        r.projectName ? `عن: المشروع ${r.projectName} - الوحدة ${r.unitNo ?? "-"}` : "",
        `البيان: ${describe(r.description)}`,
      ].filter(Boolean),
    }], ["توقيع المستلم", "توقيع العميل"]);
  } catch (error) {
    fail(error);
  }
}

export async function printContract(saleId: string) {
  try {
    const c = await api<ContractData>(`/api/sales/sales/${saleId}/contract`);
    const terms = c.settings.contractTerms.split("\n").filter((l) => l.trim());
    if (c.terms) terms.push(c.terms);
    printDocument(`عقد بيع وحدة رقم ${c.contractNo ?? "-"}`, company(c.settings), [
      {
        lines: [
          `تحرر هذا العقد بتاريخ ${c.date} بين كل من:`,
          `الطرف الأول (البائع): ${c.settings.companyName}`,
          `الطرف الثاني (المشتري): ${c.customer.name} - الرقم القومي: ${c.customer.nationalId || "........................"}`,
          `العنوان: ${c.customer.address || "........................"} - الهاتف: ${c.customer.phone || "........................"}`,
        ],
      },
      {
        heading: "بيانات الوحدة والثمن",
        lines: [
          `المشروع: ${c.project.name} - ${c.project.location}`,
          `الوحدة رقم ${c.unit.unitNo}${c.unit.floor != null ? ` - الدور ${c.unit.floor}` : ""}${c.unit.area ? ` - المساحة ${c.unit.area} م²` : ""}`,
          `الثمن الإجمالي: ${egp(c.price)} - طريقة السداد: ${c.paymentMethod ?? "-"}`,
          c.downPayment != null ? `المقدم المدفوع: ${egp(c.downPayment)}` : "",
        ].filter(Boolean),
      },
      { heading: "الشروط", lines: terms.map((t, i) => `${i + 1}. ${t}`) },
      ...(c.installments.length
        ? [{ heading: "جدول الأقساط", table: { headers: ["#", "تاريخ الاستحقاق", "المبلغ"], rows: c.installments.map((x, i) => [i + 1, x.dueDate, egp(x.amount)]) } }]
        : []),
    ], ["الطرف الأول", "الطرف الثاني"]);
  } catch (error) {
    fail(error);
  }
}
