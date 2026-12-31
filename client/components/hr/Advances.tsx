import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Advance } from "@shared/hr";
import { todayISO } from "@shared/finance";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { egp } from "@/lib/format";
import { Card, ConfirmButton, Field, Form, Input, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";
import { EmployeeSelect } from "./data";

const empty = () => ({ employeeId: "", amount: "", date: todayISO(), note: "" });

export default function Advances() {
  const send = useSend();
  const [f, setF] = useState(empty);
  const query = useQuery({ queryKey: ["advances"], queryFn: () => api<Advance[]>("/api/hr/advances") });
  if (!query.data) return <Loading query={query} />;
  return (
    <>
      <Card title="تسجيل سلفة">
        <Form submit="تسجيل السلفة" success="تم التسجيل" onSubmit={async () => {
          await send("/api/hr/advances", "POST", f);
          setF(empty());
        }}>
          <EmployeeSelect value={f.employeeId} onChange={(employeeId) => setF({ ...f, employeeId })} />
          <Field label="المبلغ"><Input type="number" step="0.01" min="0.01" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="التاريخ"><Input type="date" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          <Field label="ملاحظة"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </Form>
        <p className="mt-2 text-xs text-slate-500">تخصم السلفة من الراتب عند صرفه، وتظهر ضمن مصروف المرتبات وقتها.</p>
      </Card>
      <Card title="السلف">
        <Table headers={["الموظف", "التاريخ", "المبلغ", "المسدد", "المتبقي", "ملاحظة", ""]}
          rows={query.data.map((a) => ({
            key: a.id,
            cells: [a.employeeName, a.date, egp(a.amount), egp(a.repaid), egp(a.amount - a.repaid), a.note,
              !a.repaid && <ConfirmButton question="حذف هذه السلفة؟" success="تم الحذف" action={() => send(`/api/hr/advances/${a.id}`, "DELETE")}>حذف</ConfirmButton>],
          }))} />
      </Card>
    </>
  );
}
