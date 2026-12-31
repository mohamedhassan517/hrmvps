import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Payslip } from "@shared/hr";
import { todayISO } from "@shared/finance";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { printDocument, printSheets } from "@/lib/export";
import { egp, num } from "@/lib/format";
import { Badge, Button, Card, ConfirmButton, Field, Form, Input, Stat, Table, run } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

export default function Payroll() {
  const send = useSend();
  const [month, setMonth] = useState(() => todayISO().slice(0, 7));
  const [editing, setEditing] = useState<Payslip | null>(null);
  const query = useQuery({
    queryKey: ["payroll", month], enabled: Boolean(month),
    queryFn: () => api<Payslip[]>(`/api/hr/payroll?month=${month}`),
  });
  const rows = query.data ?? [];

  const payslip = (p: Payslip) =>
    printDocument(`مفردات مرتب شهر ${p.month}`, [p.employeeName], [{
      table: {
        headers: ["البند", "المبلغ"],
        rows: [["المرتب الأساسي", egp(p.baseSalary)], ["البدلات", egp(p.allowances)],
          [`خصم الغياب (${num(p.absentDays)} يوم)`, egp(p.absenceDeduction)], ["مكافآت", egp(p.bonus)],
          ["خصومات أخرى", egp(p.deduction)], ["خصم سلف", egp(p.advanceDeduction)], ["صافي المرتب", egp(p.net)]],
      },
    }], ["المحاسب", "الموظف"]);
  const printAll = () =>
    printSheets(`مرتبات شهر ${month}`, [{
      title: "كشف المرتبات",
      headers: ["الموظف", "الأساسي", "البدلات", "خصم الغياب", "مكافآت", "خصومات", "سلف", "الصافي", "التوقيع"],
      rows: rows.map((p) => [p.employeeName, egp(p.baseSalary), egp(p.allowances), egp(p.absenceDeduction), egp(p.bonus),
        egp(p.deduction), egp(p.advanceDeduction), egp(p.net), ""]),
    }]);

  return (
    <>
      <Card title="مرتبات الشهر" actions={
        <div className="flex flex-wrap gap-2">
          <Input aria-label="الشهر" type="month" className="!w-44" value={month} onChange={(e) => { setMonth(e.target.value); setEditing(null); }} />
          <Button onClick={() => void run(() => send("/api/hr/payroll", "POST", { month }), "تم تجهيز المرتبات")}>تجهيز / تحديث</Button>
          <Button variant="secondary" disabled={!rows.length} onClick={printAll}>طباعة الكشف</Button>
        </div>
      }>
        <p className="mb-3 text-xs text-slate-500">
          الشهر 30 يوماً. اضغط "تجهيز / تحديث" بعد تسجيل الحضور والإجازات والسلف. الصرف يسجل مصروف مرتبات بتاريخ اليوم.
        </p>
        {!query.data ? <Loading query={query} /> : (
          <Table headers={["الموظف", "الأساسي", "البدلات", "الغياب", "خصم الغياب", "مكافآت", "خصومات", "سلف", "الصافي", ""]}
            rows={rows.map((p) => ({
              key: p.id,
              cells: [p.employeeName, egp(p.baseSalary), egp(p.allowances), num(p.absentDays), egp(p.absenceDeduction),
                egp(p.bonus), egp(p.deduction), egp(p.advanceDeduction), <b>{egp(p.net)}</b>,
                <div className="flex gap-2">
                  {p.paidAt ? <Badge tone="green">صرف {p.paidAt}</Badge> : (
                    <>
                      <Button small variant="secondary" onClick={() => setEditing(p)}>تعديل</Button>
                      <ConfirmButton variant="secondary" question={`صرف ${egp(p.net)} للموظف ${p.employeeName}؟`} success="تم صرف المرتب"
                        action={() => send(`/api/hr/payroll/${p.id}/pay`, "POST", {})}>صرف</ConfirmButton>
                    </>
                  )}
                  <Button small variant="secondary" onClick={() => payslip(p)}>طباعة</Button>
                </div>],
            }))} empty='لا توجد مرتبات لهذا الشهر. اضغط "تجهيز / تحديث".' />
        )}
      </Card>
      {rows.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Stat label="إجمالي الصافي" value={egp(rows.reduce((a, p) => a + p.net, 0))} />
          <Stat label="لم يصرف بعد" value={egp(rows.filter((p) => !p.paidAt).reduce((a, p) => a + p.net, 0))} />
        </div>
      )}
      {editing && <Adjust key={editing.id} slip={editing} done={() => setEditing(null)} />}
    </>
  );
}

function Adjust({ slip, done }: { slip: Payslip; done: () => void }) {
  const send = useSend();
  const [f, setF] = useState({ bonus: String(slip.bonus), deduction: String(slip.deduction), advanceDeduction: String(slip.advanceDeduction) });
  const input = (key: keyof typeof f) => (
    <Input type="number" step="0.01" min="0" required value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
  );
  return (
    <Card title={`تعديل مرتب ${slip.employeeName}`} actions={<Button small variant="secondary" onClick={done}>إلغاء</Button>}>
      <Form submit="حفظ" success="تم الحفظ" onSubmit={async () => {
        await send(`/api/hr/payroll/${slip.id}`, "PUT", f);
        done();
      }}>
        <Field label="مكافآت">{input("bonus")}</Field>
        <Field label="خصومات">{input("deduction")}</Field>
        <Field label="خصم من السلف">{input("advanceDeduction")}</Field>
      </Form>
    </Card>
  );
}
