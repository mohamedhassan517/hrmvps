import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { CollectionRow, PayMethod } from "@shared/sales";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { printSheets } from "@/lib/export";
import { egp, payLabel } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Button, Card, ConfirmButton, PageHeader, Select, Stat, Table, run } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

export default function Collections() {
  const { isFinance } = useAuth();
  const send = useSend();
  const [method, setMethod] = useState<PayMethod>("cash");
  const query = useQuery({ queryKey: ["collections"], enabled: isFinance, queryFn: () => api<CollectionRow[]>("/api/sales/collections") });
  if (!isFinance) return <Navigate to="/dashboard" replace />;
  if (!query.data) return <Loading query={query} />;
  const late = query.data.filter((r) => r.daysLate > 0);
  const soon = query.data.filter((r) => r.daysLate === 0);
  const sum = (list: CollectionRow[]) => list.reduce((a, r) => a + r.amount, 0);

  const addNote = async (row: CollectionRow) => {
    const note = window.prompt(`ملاحظة المتابعة مع ${row.buyer}`)?.trim();
    if (note) await run(() => send(`/api/sales/collections/${row.id}/notes`, "POST", { note }), "تم حفظ المتابعة");
  };
  const print = () =>
    printSheets("متابعة التحصيل", [{
      title: "الأقساط المتأخرة والقادمة خلال شهر",
      headers: ["المشتري", "الهاتف", "المشروع", "الوحدة", "الاستحقاق", "أيام التأخير", "المبلغ", "آخر متابعة"],
      rows: query.data.map((r) => [r.buyer, r.phone, r.projectName, r.unitNo, r.dueDate, r.daysLate, egp(r.amount), r.lastNote ?? ""]),
    }]);

  return (
    <>
      <PageHeader title="التحصيل" subtitle="الأقساط المتأخرة والمستحقة خلال شهر">
        <Button variant="secondary" onClick={print}>طباعة</Button>
      </PageHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Stat label="متأخرات" value={egp(sum(late))} hint={`${late.length} قسط`} tone={late.length ? "red" : "green"} />
        <Stat label="مستحق خلال شهر" value={egp(sum(soon))} hint={`${soon.length} قسط`} tone="amber" />
      </div>
      <Card title="الأقساط" actions={
        <label className="flex items-center gap-2 text-xs text-slate-500">طريقة السداد
          <Select className="!w-36" value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
            {Object.entries(payLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </label>
      }>
        <Table headers={["المشتري", "الهاتف", "المشروع / الوحدة", "الاستحقاق", "المبلغ", "الحالة", "آخر متابعة", ""]}
          rows={query.data.map((r) => ({
            key: r.id,
            cells: [r.buyer, r.phone ? <a className="text-indigo-700" dir="ltr" href={`tel:${r.phone}`}>{r.phone}</a> : "-",
              <Link className="text-indigo-700" to={`/projects/${r.projectId}`}>{r.projectName} / {r.unitNo}</Link>,
              r.dueDate, egp(r.amount),
              r.daysLate ? <Badge tone="red">متأخر {r.daysLate} يوم</Badge> : <Badge tone="amber">قادم</Badge>,
              r.lastNote ? <span className="text-xs">{r.lastNote} ({r.lastNoteDate})</span> : "-",
              <div className="flex gap-2">
                <Button small variant="secondary" onClick={() => void addNote(r)}>متابعة</Button>
                <ConfirmButton variant="secondary" question={`تأكيد سداد ${egp(r.amount)} من ${r.buyer} (${payLabel[method]})؟`}
                  success="تم تسجيل السداد" action={() => send(`/api/installments/${r.id}/pay`, "POST", { payMethod: method })}>سداد</ConfirmButton>
              </div>],
          }))} empty="لا توجد أقساط متأخرة أو قريبة" />
      </Card>
    </>
  );
}
