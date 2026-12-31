import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { CustomerHistory } from "@shared/sales";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { printContract, printReceipt } from "@/lib/documents";
import { describe, egp } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Button, Card, Form, PageHeader, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";
import { CustomerFields } from "./Customers";

export default function CustomerPage() {
  const { id } = useParams();
  const { isFinance } = useAuth();
  const query = useQuery({
    queryKey: ["customer", id], enabled: isFinance,
    queryFn: () => api<CustomerHistory>(`/api/sales/customers/${id}`),
  });
  if (!isFinance) return <Navigate to="/dashboard" replace />;
  if (!query.data) return <Loading query={query} />;
  return <Details key={id} data={query.data} />;
}

function Details({ data }: { data: CustomerHistory }) {
  const send = useSend();
  const { id, ...fields } = data.customer;
  const [form, setForm] = useState(fields);
  return (
    <>
      <PageHeader title={data.customer.name} subtitle={data.customer.phone}>
        <Link to="/customers"><Button variant="secondary">رجوع</Button></Link>
      </PageHeader>
      <Card title="بيانات العميل">
        <Form submit="حفظ" success="تم الحفظ" onSubmit={() => send(`/api/sales/customers/${id}`, "PUT", form)}>
          <CustomerFields value={form} onChange={setForm} />
        </Form>
      </Card>
      <Card title="الوحدات المشتراة">
        <Table headers={["العقد", "التاريخ", "المشروع", "الوحدة", "السعر", "المدفوع", "المتبقي", ""]}
          rows={data.sales.map((s) => ({
            key: s.id,
            cells: [s.contractNo ?? "-", s.date, <Link className="text-indigo-700" to={`/projects/${s.projectId}`}>{s.projectName}</Link>,
              s.unitNo, egp(s.price), egp(s.paid), egp(s.price - s.paid),
              <Button small variant="secondary" onClick={() => void printContract(s.id)}>طباعة العقد</Button>],
          }))} />
      </Card>
      {data.reservations.length > 0 && (
        <Card title="الوحدات المحجوزة">
          <Table headers={["المشروع", "الوحدة"]}
            rows={data.reservations.map((r) => ({ key: r.projectId + r.unitNo, cells: [r.projectName, r.unitNo] }))} />
        </Card>
      )}
      <Card title="المدفوعات">
        <Table headers={["الإيصال", "التاريخ", "البيان", "المبلغ", ""]}
          rows={data.payments.map((p) => ({
            key: p.id,
            cells: [p.receiptNo ?? "-", p.date, describe(p.description), egp(p.amount),
              <Button small variant="secondary" onClick={() => void printReceipt(p.id)}>طباعة الإيصال</Button>],
          }))} />
      </Card>
    </>
  );
}
