import { useState } from "react";
import { Link } from "react-router-dom";
import { useSend, useSnapshot } from "@/lib/data";
import { egp } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Card, Field, Form, Input, PageHeader } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

const blank = { name: "", location: "", floors: "", units: "" };

export default function Projects() {
  const { isFinance } = useAuth();
  const query = useSnapshot();
  const send = useSend();
  const [form, setForm] = useState(blank);
  const [search, setSearch] = useState("");
  if (!query.data) return <Loading query={query} />;
  const { projects, sales, costs } = query.data;
  const shown = projects.filter((p) => `${p.name} ${p.location}`.includes(search.trim()));

  const input = (key: keyof typeof blank, label: string, type = "text") => (
    <Field label={label}>
      <Input required type={type} min={1} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </Field>
  );

  return (
    <>
      <PageHeader title="المشروعات">
        <Input placeholder="بحث بالاسم أو الموقع..." aria-label="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
      </PageHeader>

      {isFinance && (
        <Card title="مشروع جديد">
          <Form className="lg:!grid-cols-5" submit="إضافة المشروع" success="تمت إضافة المشروع"
            onSubmit={async () => {
              await send("/api/projects", "POST", form);
              setForm(blank);
            }}>
            {input("name", "اسم المشروع")}
            {input("location", "الموقع")}
            {input("floors", "عدد الأدوار", "number")}
            {input("units", "عدد الوحدات", "number")}
          </Form>
        </Card>
      )}

      {!shown.length && <p className="py-8 text-center text-sm text-slate-500">لا توجد مشروعات</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p) => {
          const sold = sales.filter((s) => s.projectId === p.id);
          const percent = Math.min(100, Math.round((sold.length / p.units) * 100));
          return (
            <Link key={p.id} to={`/projects/${p.id}`} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{p.name}</h2>
                  <p className="text-sm text-slate-500">{p.location}</p>
                </div>
                <Badge tone="blue">{p.floors} دور / {p.units} وحدة</Badge>
              </div>
              {isFinance && (
                <div className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-slate-500">المبيعات</span><span>{egp(sold.reduce((a, s) => a + s.price, 0))}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">التكاليف</span><span>{egp(costs.filter((c) => c.projectId === p.id).reduce((a, c) => a + c.amount, 0))}</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-indigo-600" style={{ width: `${percent}%` }} /></div>
                  <p className="text-xs text-slate-500">تم بيع {sold.length} من {p.units} ({percent}%)</p>
                </div>
              )}
            </Link>
          );
        })}
      </div>
    </>
  );
}
