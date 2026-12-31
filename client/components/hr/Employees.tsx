import { useState } from "react";
import type { EmployeeSummary } from "@shared/hr";
import { todayISO } from "@shared/finance";
import { useSend } from "@/lib/data";
import { egp } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Button, Card, ConfirmButton, Field, Form, Input, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";
import { useEmployees } from "./data";

const empty = () => ({
  id: "", name: "", phone: "", jobTitle: "", department: "", hireDate: todayISO(),
  baseSalary: "", allowances: "0", annualLeave: "21", active: true,
});

export default function Employees() {
  const { user } = useAuth();
  const send = useSend();
  const query = useEmployees();
  const [f, setF] = useState(empty);
  if (!query.data) return <Loading query={query} />;
  type Key = Exclude<keyof ReturnType<typeof empty>, "active" | "id">;
  const input = (key: Key, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Input value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...props} />
  );
  const edit = (e: EmployeeSummary) => {
    setF({
      id: e.id, name: e.name, phone: e.phone, jobTitle: e.jobTitle, department: e.department, hireDate: e.hireDate,
      baseSalary: String(e.baseSalary), allowances: String(e.allowances), annualLeave: String(e.annualLeave), active: e.active,
    });
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <Card title={f.id ? "تعديل موظف" : "موظف جديد"} actions={f.id && <Button small variant="secondary" onClick={() => setF(empty())}>إلغاء التعديل</Button>}>
        <Form submit={f.id ? "حفظ التعديل" : "إضافة الموظف"} success="تم الحفظ" onSubmit={async () => {
          const { id, ...body } = f;
          await send(id ? `/api/hr/employees/${id}` : "/api/hr/employees", id ? "PUT" : "POST", body);
          setF(empty());
        }}>
          <Field label="الاسم">{input("name", { required: true })}</Field>
          <Field label="الوظيفة">{input("jobTitle")}</Field>
          <Field label="القسم">{input("department")}</Field>
          <Field label="الهاتف">{input("phone")}</Field>
          <Field label="تاريخ التعيين">{input("hireDate", { type: "date", required: true })}</Field>
          <Field label="المرتب الأساسي">{input("baseSalary", { type: "number", step: "0.01", min: "1", required: true })}</Field>
          <Field label="البدلات">{input("allowances", { type: "number", step: "0.01", min: "0" })}</Field>
          <Field label="رصيد الإجازة السنوي">{input("annualLeave", { type: "number", min: "0" })}</Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> على رأس العمل
          </label>
        </Form>
      </Card>
      <Card title="الموظفون">
        <Table headers={["الاسم", "الوظيفة", "القسم", "المرتب", "البدلات", "رصيد الإجازة", "سلف مفتوحة", "الحالة", ""]}
          rows={query.data.map((e) => ({
            key: e.id,
            cells: [e.name, e.jobTitle || "-", e.department || "-", egp(e.baseSalary), egp(e.allowances), e.leaveLeft, egp(e.openAdvance),
              <Badge tone={e.active ? "green" : "gray"}>{e.active ? "نشط" : "غير نشط"}</Badge>,
              <div className="flex gap-2">
                <Button small variant="secondary" onClick={() => edit(e)}>تعديل</Button>
                {user!.role === "manager" && (
                  <ConfirmButton question={`حذف الموظف ${e.name}؟`} success="تم الحذف" action={() => send(`/api/hr/employees/${e.id}`, "DELETE")}>حذف</ConfirmButton>
                )}
              </div>],
          }))} />
      </Card>
    </>
  );
}
