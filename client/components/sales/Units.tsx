import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { CustomerSummary, Unit } from "@shared/sales";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { egp, num, unitStatusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button, Card, ConfirmButton, Field, Form, Input, Select } from "@/components/app/ui";

export const useCustomers = (enabled = true) =>
  useQuery({ queryKey: ["customers"], enabled, queryFn: () => api<CustomerSummary[]>("/api/sales/customers") });

const tile = {
  available: "border-emerald-200 bg-emerald-50 text-emerald-900",
  reserved: "border-amber-200 bg-amber-50 text-amber-900",
  sold: "border-rose-200 bg-rose-50 text-rose-900",
};

export function UnitsCard({ projectId, units, total, onSell }: {
  projectId: string; units: Unit[]; total: number; onSell: (unit: Unit) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const unit = units.find((u) => u.id === selected);
  const count = (s: Unit["status"]) => units.filter((u) => u.status === s).length;

  return (
    <Card title="الوحدات" actions={
      <span className="text-xs text-slate-500">
        متاحة {count("available")} - محجوزة {count("reserved")} - مباعة {count("sold")} - المسجل {units.length} من {total}
      </span>
    }>
      {units.length < total && <AddUnits projectId={projectId} />}
      {!units.length ? (
        <p className="py-4 text-center text-sm text-slate-500">أضف وحدات المشروع ليظهر مخطط الحالة</p>
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8">
          {units.map((u) => (
            <button key={u.id} type="button" onClick={() => setSelected(u.id === selected ? null : u.id)}
              className={cn("rounded-lg border p-2 text-center", tile[u.status], u.id === selected && "ring-2 ring-indigo-500")}>
              <div className="font-bold">{u.unitNo}</div>
              <div className="text-xs">{unitStatusLabel[u.status]}</div>
            </button>
          ))}
        </div>
      )}
      {unit && <UnitDetails key={unit.id} projectId={projectId} unit={unit} onSell={onSell} />}
    </Card>
  );
}

function AddUnits({ projectId }: { projectId: string }) {
  const send = useSend();
  const empty = { mode: "plan", unitNo: "", floors: "", perFloor: "", floor: "", area: "", price: "" };
  const [f, setF] = useState(empty);
  const input = (key: keyof typeof empty, required = false) => (
    <Input type={key === "unitNo" ? "text" : "number"} required={required} value={f[key]}
      onChange={(e) => setF({ ...f, [key]: e.target.value })} />
  );
  return (
    <Form submit="إضافة الوحدات" success="تمت إضافة الوحدات" onSubmit={async () => {
      const shared = { area: f.area || null, price: f.price || null };
      await send(`/api/projects/${projectId}/units`, "POST",
        f.mode === "plan" ? { floors: f.floors, perFloor: f.perFloor, ...shared } : { unitNo: f.unitNo, floor: f.floor || null, ...shared });
      setF(empty);
    }}>
      <Field label="طريقة الإضافة">
        <Select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
          <option value="plan">كل الأدوار مرة واحدة</option>
          <option value="one">وحدة واحدة</option>
        </Select>
      </Field>
      {f.mode === "plan" ? (
        <>
          <Field label="عدد الأدوار">{input("floors", true)}</Field>
          <Field label="وحدات كل دور">{input("perFloor", true)}</Field>
        </>
      ) : (
        <>
          <Field label="رقم الوحدة">{input("unitNo", true)}</Field>
          <Field label="الدور">{input("floor")}</Field>
        </>
      )}
      <Field label="المساحة (م²)">{input("area")}</Field>
      <Field label="السعر">{input("price")}</Field>
    </Form>
  );
}

function UnitDetails({ projectId, unit, onSell }: { projectId: string; unit: Unit; onSell: (unit: Unit) => void }) {
  const send = useSend();
  const customers = useCustomers();
  const [f, setF] = useState({
    floor: String(unit.floor ?? ""), area: String(unit.area ?? ""), price: String(unit.price ?? ""),
    notes: unit.notes, customerId: unit.status === "reserved" ? unit.customerId ?? "" : "",
  });
  const url = `/api/projects/${projectId}/units/${unit.id}`;
  return (
    <div className="mt-4 rounded-lg border border-slate-200 p-3">
      <p className="mb-3 text-sm">
        <b>الوحدة {unit.unitNo}</b> - {unitStatusLabel[unit.status]}
        {unit.area ? ` - ${num(unit.area)} م²` : ""}{unit.price ? ` - ${egp(unit.price)}` : ""}
        {unit.customerId && <> - <Link className="text-indigo-700" to={`/customers/${unit.customerId}`}>{unit.customerName}</Link></>}
      </p>
      <Form submit="حفظ الوحدة" success="تم الحفظ" onSubmit={() =>
        send(url, "PUT", { floor: f.floor || null, area: f.area || null, price: f.price || null, notes: f.notes, customerId: f.customerId || null })}>
        <Field label="الدور"><Input type="number" value={f.floor} onChange={(e) => setF({ ...f, floor: e.target.value })} /></Field>
        <Field label="المساحة (م²)"><Input type="number" step="0.01" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></Field>
        <Field label="السعر"><Input type="number" step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        {unit.status !== "sold" && (
          <Field label="محجوزة للعميل">
            <Select value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })}>
              <option value="">غير محجوزة</option>
              {customers.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="ملاحظات" className="sm:col-span-2"><Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </Form>
      {unit.status !== "sold" && (
        <div className="mt-3 flex gap-2">
          <Button small onClick={() => onSell(unit)}>بيع هذه الوحدة</Button>
          <ConfirmButton question={`حذف الوحدة ${unit.unitNo}؟`} success="تم حذف الوحدة" action={() => send(url, "DELETE")}>حذف الوحدة</ConfirmButton>
        </div>
      )}
    </div>
  );
}
