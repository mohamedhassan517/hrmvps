import { useState } from "react";
import type { TransType } from "@shared/accounting";
import { todayISO } from "@shared/finance";
import { useSend, useSnapshot } from "@/lib/data";
import { describe, egp, typeLabel } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Card, ConfirmButton, Field, Form, Input, PageHeader, Select, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

const blank = () => ({ type: "expense" as TransType, amount: "", description: "", date: todayISO(), projectId: "" });

export default function Transactions() {
  const { user, isFinance } = useAuth();
  const query = useSnapshot();
  const send = useSend();
  const [form, setForm] = useState(blank);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  if (!query.data) return <Loading query={query} />;
  const { transactions, projects } = query.data;

  const names = new Map(projects.map((p) => [p.id, p.name]));
  const shown = transactions.filter(
    (t) => (!type || t.type === type) && `${t.description} ${names.get(t.projectId!) ?? ""} ${t.date}`.includes(search.trim()),
  );

  return (
    <>
      <PageHeader title="المعاملات المالية" subtitle={isFinance ? undefined : "تظهر معاملاتك فقط، وتحتاج إلى اعتماد"} />
      <Card title="إضافة معاملة">
        <Form submit="إضافة" success="تمت إضافة المعاملة"
          onSubmit={async () => {
            await send("/api/accounting/transactions", "POST", { ...form, projectId: form.projectId || null });
            setForm(blank());
          }}>
          <Field label="النوع">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as TransType })}>
              {Object.entries(typeLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="المبلغ">
            <Input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          </Field>
          <Field label="التاريخ">
            <Input required type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <Field label="المشروع">
            <Select value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
              <option value="">بدون مشروع</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="الوصف" className="sm:col-span-2 lg:col-span-3">
            <Input required maxLength={191} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </Form>
      </Card>

      <Card title={`السجل (${shown.length})`} actions={
        <div className="flex gap-2">
          <Input placeholder="بحث..." aria-label="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select aria-label="النوع" className="!w-32" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">كل الأنواع</option>
            {Object.entries(typeLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </div>
      }>
        <Table
          headers={["التاريخ", "النوع", "الوصف", "المشروع", "المبلغ", "الحالة", ""]}
          rows={shown.map((t) => ({
            key: t.id,
            cells: [
              <span className="whitespace-nowrap">{t.date}</span>,
              t.source === "inventory_receipt" ? <Badge tone="blue">شراء مخزون</Badge>
                : <Badge tone={t.type === "revenue" ? "green" : "red"}>{typeLabel[t.type]}</Badge>,
              describe(t.description),
              names.get(t.projectId!) ?? "-",
              <span className="whitespace-nowrap font-medium">{egp(t.amount)}</span>,
              t.approved ? <Badge tone="green">معتمد</Badge> : <Badge tone="amber">بانتظار الاعتماد</Badge>,
              <div className="flex gap-2">
                {isFinance && !t.approved && (
                  <ConfirmButton variant="secondary" question="اعتماد المعاملة؟" success="تم الاعتماد"
                    action={() => send(`/api/accounting/transactions/${t.id}/approve`, "POST")}>اعتماد</ConfirmButton>
                )}
                {isFinance && t.source !== "sale" && (user!.role === "manager" || !t.approved) && (
                  <ConfirmButton question="حذف المعاملة؟ سيتم أيضاً إلغاء أثرها على المخزون أو القسط أو التكلفة." success="تم الحذف"
                    action={() => send(`/api/accounting/transactions/${t.id}`, "DELETE")}>حذف</ConfirmButton>
                )}
              </div>,
            ],
          }))}
        />
      </Card>
    </>
  );
}
