import { useState } from "react";
import { todayISO } from "@shared/finance";
import { useSend, useSnapshot } from "@/lib/data";
import { egp, num } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Card, ConfirmButton, Field, Form, Input, PageHeader, Select, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

const newItem = { name: "", unit: "طن", quantity: "", min: "", unitCost: "" };
const newReceipt = () => ({ itemId: "", qty: "", unitPrice: "", supplier: "", date: todayISO() });
const newIssue = () => ({ itemId: "", qty: "", unitPrice: "", projectId: "", date: todayISO() });

export default function Inventory() {
  const { isFinance } = useAuth();
  const query = useSnapshot();
  const send = useSend();
  const [item, setItem] = useState(newItem);
  const [receipt, setReceipt] = useState(newReceipt);
  const [issue, setIssue] = useState(newIssue);
  if (!query.data) return <Loading query={query} />;
  const { items, movements, projects } = query.data;
  const chosen = items.find((i) => i.id === issue.itemId);
  const needsPrice = isFinance && chosen && !chosen.avgCost;

  const itemSelect = (value: string, onChange: (v: string) => void) => (
    <Select required value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">اختر المادة</option>
      {items.map((i) => <option key={i.id} value={i.id}>{i.name} (متاح {num(i.quantity)} {i.unit})</option>)}
    </Select>
  );
  const number = (value: string, onChange: (v: string) => void, extra = {}) => (
    <Input required type="number" min="0" step="0.01" value={value} onChange={(e) => onChange(e.target.value)} {...extra} />
  );

  return (
    <>
      <PageHeader title="المخزون" subtitle="تُحسب تكلفة المواد على المشروع عند صرفها" />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="وارد من مورد">
          <Form className="lg:!grid-cols-2" submit="تسجيل الوارد" success="تم تسجيل الوارد"
            onSubmit={async () => {
              await send("/api/accounting/inventory/receipt", "POST", receipt);
              setReceipt(newReceipt());
            }}>
            <Field label="المادة">{itemSelect(receipt.itemId, (itemId) => setReceipt({ ...receipt, itemId }))}</Field>
            <Field label="المورد"><Input required value={receipt.supplier} onChange={(e) => setReceipt({ ...receipt, supplier: e.target.value })} /></Field>
            <Field label="الكمية">{number(receipt.qty, (qty) => setReceipt({ ...receipt, qty }))}</Field>
            <Field label="سعر الوحدة">{number(receipt.unitPrice, (unitPrice) => setReceipt({ ...receipt, unitPrice }))}</Field>
            <Field label="التاريخ"><Input required type="date" value={receipt.date} onChange={(e) => setReceipt({ ...receipt, date: e.target.value })} /></Field>
          </Form>
        </Card>

        <Card title="صرف لمشروع">
          <Form className="lg:!grid-cols-2" submit="تسجيل الصرف" success="تم تسجيل الصرف"
            onSubmit={async () => {
              await send("/api/accounting/inventory/issue", "POST", { ...issue, unitPrice: issue.unitPrice || undefined });
              setIssue(newIssue());
            }}>
            <Field label="المادة">{itemSelect(issue.itemId, (itemId) => setIssue({ ...issue, itemId }))}</Field>
            <Field label="المشروع">
              <Select required value={issue.projectId} onChange={(e) => setIssue({ ...issue, projectId: e.target.value })}>
                <option value="">اختر المشروع</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="الكمية">{number(issue.qty, (qty) => setIssue({ ...issue, qty }), { max: chosen?.quantity })}</Field>
            {needsPrice && <Field label="سعر الوحدة">{number(issue.unitPrice, (unitPrice) => setIssue({ ...issue, unitPrice }))}</Field>}
            <Field label="التاريخ"><Input required type="date" value={issue.date} onChange={(e) => setIssue({ ...issue, date: e.target.value })} /></Field>
          </Form>
        </Card>
      </div>

      {isFinance && (
        <Card title="إضافة مادة جديدة">
          <Form submit="حفظ المادة" success="تم حفظ المادة"
            onSubmit={async () => {
              await send("/api/accounting/inventory/items", "POST", { ...item, unitCost: item.unitCost || 0 });
              setItem(newItem);
            }}>
            <Field label="اسم المادة"><Input required value={item.name} onChange={(e) => setItem({ ...item, name: e.target.value })} /></Field>
            <Field label="الوحدة">
              <Select value={item.unit} onChange={(e) => setItem({ ...item, unit: e.target.value })}>
                {["طن", "قطعة", "متر", "لتر", "شيكارة", "متر مكعب"].map((u) => <option key={u}>{u}</option>)}
              </Select>
            </Field>
            <Field label="الرصيد الافتتاحي">{number(item.quantity, (quantity) => setItem({ ...item, quantity }))}</Field>
            <Field label="الحد الأدنى">{number(item.min, (min) => setItem({ ...item, min }))}</Field>
            <Field label="تكلفة وحدة الرصيد (اختياري)">{number(item.unitCost, (unitCost) => setItem({ ...item, unitCost }), { required: false })}</Field>
          </Form>
        </Card>
      )}

      <Card title="أرصدة المخزون">
        <Table
          headers={["المادة", "المتاح", "الحد الأدنى", ...(isFinance ? ["متوسط التكلفة"] : []), "الحالة", ""]}
          rows={items.map((i) => ({
            key: i.id,
            cells: [i.name, `${num(i.quantity)} ${i.unit}`, num(i.min), ...(isFinance ? [egp(i.avgCost)] : []),
              i.quantity <= i.min ? <Badge tone="red">منخفض</Badge> : <Badge tone="green">جيد</Badge>,
              isFinance && !movements.some((m) => m.itemId === i.id) && (
                <ConfirmButton question={`حذف ${i.name}؟`} success="تم الحذف"
                  action={() => send(`/api/accounting/inventory/items/${i.id}`, "DELETE")}>حذف</ConfirmButton>
              )],
          }))}
        />
      </Card>

      <Card title="حركة المخزون">
        <Table
          headers={["التاريخ", "الحركة", "المادة", "الكمية", ...(isFinance ? ["الإجمالي"] : []), "المورد / المشروع"]}
          rows={movements.map((m) => ({
            key: m.id,
            cells: [m.date, <Badge tone={m.kind === "in" ? "green" : "amber"}>{m.kind === "in" ? "وارد" : "صرف"}</Badge>,
              items.find((i) => i.id === m.itemId)?.name ?? "-", num(m.qty), ...(isFinance ? [egp(m.total)] : []), m.party],
          }))}
        />
      </Card>
    </>
  );
}
