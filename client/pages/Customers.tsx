import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import type { Customer } from "@shared/sales";
import { useSend } from "@/lib/data";
import { egp } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Card, ConfirmButton, Field, Form, Input, PageHeader, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";
import { useCustomers } from "@/components/sales/Units";

export const emptyCustomer: Omit<Customer, "id"> = { name: "", phone: "", nationalId: "", address: "", notes: "" };

export function CustomerFields({ value, onChange }: { value: Omit<Customer, "id">; onChange: (v: Omit<Customer, "id">) => void }) {
  const input = (key: keyof Omit<Customer, "id">, required = false) => (
    <Input required={required} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
  );
  return (
    <>
      <Field label="الاسم">{input("name", true)}</Field>
      <Field label="الهاتف">{input("phone")}</Field>
      <Field label="الرقم القومي">{input("nationalId")}</Field>
      <Field label="العنوان">{input("address")}</Field>
      <Field label="ملاحظات" className="sm:col-span-2">{input("notes")}</Field>
    </>
  );
}

export default function Customers() {
  const { isFinance } = useAuth();
  const send = useSend();
  const query = useCustomers();
  const [form, setForm] = useState(emptyCustomer);
  const [search, setSearch] = useState("");
  if (!isFinance) return <Navigate to="/dashboard" replace />;
  if (!query.data) return <Loading query={query} />;
  const shown = query.data.filter((c) => `${c.name} ${c.phone} ${c.nationalId}`.includes(search.trim()));

  return (
    <>
      <PageHeader title="العملاء" />
      <Card title="عميل جديد">
        <Form submit="إضافة العميل" success="تمت إضافة العميل" onSubmit={async () => {
          await send("/api/sales/customers", "POST", form);
          setForm(emptyCustomer);
        }}>
          <CustomerFields value={form} onChange={setForm} />
        </Form>
      </Card>
      <Card title="قائمة العملاء" actions={
        <Input aria-label="بحث" placeholder="بحث بالاسم أو الهاتف" className="!w-56" value={search} onChange={(e) => setSearch(e.target.value)} />
      }>
        <Table headers={["الاسم", "الهاتف", "الوحدات", "قيمة المشتريات", "المدفوع", "المتأخر", ""]}
          rows={shown.map((c) => ({
            key: c.id,
            cells: [
              <Link className="font-medium text-indigo-700" to={`/customers/${c.id}`}>{c.name}</Link>,
              c.phone || "-", c.units, egp(c.value), egp(c.paid),
              c.overdue > 0 ? <Badge tone="red">{egp(c.overdue)}</Badge> : "-",
              !c.units && <ConfirmButton question={`حذف العميل ${c.name}؟`} success="تم الحذف"
                action={() => send(`/api/sales/customers/${c.id}`, "DELETE")}>حذف</ConfirmButton>,
            ],
          }))} />
      </Card>
    </>
  );
}
