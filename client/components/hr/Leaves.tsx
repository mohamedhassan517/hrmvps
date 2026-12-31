import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Leave } from "@shared/hr";
import { todayISO } from "@shared/finance";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { leaveLabel } from "@/lib/format";
import { Card, ConfirmButton, Field, Form, Input, Select, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";
import { EmployeeSelect } from "./data";

const empty = () => ({ employeeId: "", type: "annual", from: todayISO(), to: todayISO(), note: "" });

export default function Leaves() {
  const send = useSend();
  const [f, setF] = useState(empty);
  const query = useQuery({ queryKey: ["leaves"], queryFn: () => api<Leave[]>("/api/hr/leaves") });
  if (!query.data) return <Loading query={query} />;
  return (
    <>
      <Card title="تسجيل إجازة">
        <Form submit="تسجيل الإجازة" success="تم التسجيل" onSubmit={async () => {
          await send("/api/hr/leaves", "POST", f);
          setF(empty());
        }}>
          <EmployeeSelect value={f.employeeId} onChange={(employeeId) => setF({ ...f, employeeId })} />
          <Field label="النوع">
            <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
              {Object.entries(leaveLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="من"><Input type="date" required value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="إلى"><Input type="date" required value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label="ملاحظة" className="sm:col-span-2"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </Form>
        <p className="mt-2 text-xs text-slate-500">تحسب الأيام كاملة بما فيها أيام العطلات. الإجازة بدون مرتب تخصم من الراتب.</p>
      </Card>
      <Card title="الإجازات">
        <Table headers={["الموظف", "النوع", "من", "إلى", "الأيام", "ملاحظة", ""]}
          rows={query.data.map((l) => ({
            key: l.id,
            cells: [l.employeeName, leaveLabel[l.type], l.from, l.to, l.days, l.note,
              <ConfirmButton question="حذف هذه الإجازة؟" success="تم الحذف" action={() => send(`/api/hr/leaves/${l.id}`, "DELETE")}>حذف</ConfirmButton>],
          }))} />
      </Card>
    </>
  );
}
