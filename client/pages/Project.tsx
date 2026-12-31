import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { ProjectCost, ProjectSale, ProjectSnapshot } from "@shared/accounting";
import { todayISO } from "@shared/finance";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { printSheets, type Sheet } from "@/lib/export";
import { costLabel, egp, payLabel } from "@/lib/format";
import { printContract, printReceipt } from "@/lib/documents";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Button, Card, ConfirmButton, Field, Form, Input, PageHeader, Select, Stat, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";
import { UnitsCard, useCustomers } from "@/components/sales/Units";

const newCost = () => ({ type: "construction", customTypeLabel: "", amount: "", date: todayISO(), note: "" });
const newSale = () => ({
  unitNo: "", buyer: "", price: "", date: todayISO(), area: "", terms: "", method: "cash",
  downPayment: "", monthlyAmount: "", months: "", firstDueDate: todayISO(), phone: "", payMethod: "cash",
});

const label = (c: ProjectCost) => c.customTypeLabel || costLabel[c.type];

export default function Project() {
  const { id } = useParams();
  const { user, isFinance } = useAuth();
  const navigate = useNavigate();
  const send = useSend();
  const [cost, setCost] = useState(newCost);
  const [sale, setSale] = useState(newSale);
  const [filter, setFilter] = useState("open");
  const query = useQuery({ queryKey: ["project", id], queryFn: () => api<ProjectSnapshot>(`/api/projects/${id}`) });
  const customers = useCustomers(isFinance);
  if (!query.data) return <Loading query={query} />;
  const { project, costs, sales, installments, units } = query.data;
  const known = customers.data?.find((c) => c.name === sale.buyer.trim());
  const today = todayISO();

  const paidFor = (s: ProjectSale) => {
    const own = installments.filter((i) => i.saleId === s.id);
    if (s.paymentMethod !== "تقسيط") return { paid: s.price, left: 0, own };
    const paid = (s.downPayment ?? 0) + own.filter((i) => i.paid).reduce((a, i) => a + i.amount, 0);
    return { paid, left: own.filter((i) => !i.paid).reduce((a, i) => a + i.amount, 0), own };
  };
  const totalCost = costs.reduce((a, c) => a + c.amount, 0);
  const collected = sales.reduce((a, s) => a + paidFor(s).paid, 0);
  const outstanding = sales.reduce((a, s) => a + paidFor(s).left, 0);
  const isDue = (i: { paid: boolean; dueDate: string }) => !i.paid && i.dueDate <= today;
  const shown = installments.filter((i) =>
    filter === "paid" ? i.paid : filter === "due" ? isDue(i) : filter === "open" ? !i.paid : true,
  );

  const print = (title: string, sheets: Sheet[]) => {
    if (!printSheets(title, sheets)) window.alert("اسمح بالنوافذ المنبثقة للطباعة");
  };
  const report = () =>
    print(`تقرير الأقساط - ${project.name}`, sales.filter((s) => paidFor(s).own.length).map((s) => ({
      title: `${s.buyer} - الوحدة ${s.unitNo}`,
      subtitle: `السعر ${egp(s.price)} | المدفوع ${egp(paidFor(s).paid)} | المتبقي ${egp(paidFor(s).left)}`,
      headers: ["تاريخ الاستحقاق", "المبلغ", "الحالة", "تاريخ السداد"],
      rows: paidFor(s).own.map((i) => [i.dueDate, egp(i.amount), i.paid ? "مسدد" : isDue(i) ? "متأخر" : "غير مسدد", i.paidAt ?? "-"]),
    })));

  const costInput = (key: keyof ReturnType<typeof newCost>, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Input value={cost[key]} onChange={(e) => setCost({ ...cost, [key]: e.target.value })} {...extra} />
  );
  const saleInput = (key: keyof ReturnType<typeof newSale>, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Input value={sale[key]} onChange={(e) => setSale({ ...sale, [key]: e.target.value })} {...extra} />
  );
  const money = { type: "number", min: "0", step: "0.01", required: true };
  const planTotal = Number(sale.downPayment || 0) + Number(sale.monthlyAmount || 0) * Number(sale.months || 0);

  return (
    <>
      <PageHeader title={project.name} subtitle={`${project.location} - ${project.floors} دور - ${project.units} وحدة`}>
        <Link to="/projects"><Button variant="secondary">رجوع</Button></Link>
        {user!.role === "manager" && (
          <ConfirmButton question="حذف المشروع وكل تكاليفه ومعاملاته؟" success="تم حذف المشروع"
            action={async () => {
              await send(`/api/projects/${id}`, "DELETE");
              navigate("/projects");
            }}>حذف المشروع</ConfirmButton>
        )}
      </PageHeader>

      {!isFinance ? (
        <Card><p className="text-sm text-slate-500">بيانات المبيعات والتكاليف متاحة للمدير والمحاسب.</p></Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="الوحدات المباعة" value={`${sales.length} / ${project.units}`} />
            <Stat label="المحصل" value={egp(collected)} />
            <Stat label="أقساط متبقية" value={egp(outstanding)} tone="red"
              hint={installments.some(isDue) ? `${installments.filter(isDue).length} قسط متأخر` : undefined} />
            <Stat label="التكاليف" value={egp(totalCost)} hint={`الصافي المحصل ${egp(collected - totalCost)}`}
              tone={collected >= totalCost ? "green" : "red"} />
          </div>

          <UnitsCard projectId={project.id} units={units} total={project.units}
            onSell={(u) => {
              setSale({ ...sale, unitNo: u.unitNo, price: String(u.price ?? ""), area: String(u.area ?? ""), buyer: u.customerName ?? "" });
              document.getElementById("sale-form")?.scrollIntoView({ behavior: "smooth" });
            }} />

          <div id="sale-form">
          <Card title="تسجيل بيع وحدة">
            <Form submit="تسجيل البيع" success="تم تسجيل البيع"
              onSubmit={async () => {
                const { method, downPayment, monthlyAmount, months, firstDueDate, ...rest } = sale;
                await send(`/api/projects/${id}/sales`, "POST", {
                  ...rest,
                  customerId: known?.id,
                  plan: method === "plan" ? { downPayment: downPayment || 0, monthlyAmount, months, firstDueDate } : null,
                });
                setSale(newSale());
              }}>
              <Field label="رقم الوحدة">{saleInput("unitNo", { required: true })}</Field>
              <Field label="المشتري">{saleInput("buyer", { required: true, list: "customers" })}</Field>
              <datalist id="customers">{customers.data?.map((c) => <option key={c.id} value={c.name} />)}</datalist>
              {!known && <Field label="هاتف المشتري">{saleInput("phone")}</Field>}
              <Field label="استلام المبلغ">
                <Select value={sale.payMethod} onChange={(e) => setSale({ ...sale, payMethod: e.target.value })}>
                  {Object.entries(payLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </Field>
              <Field label="السعر">{saleInput("price", money)}</Field>
              <Field label="التاريخ">{saleInput("date", { type: "date", required: true })}</Field>
              <Field label="المساحة (م²)">{saleInput("area")}</Field>
              <Field label="طريقة الدفع">
                <Select value={sale.method} onChange={(e) => setSale({ ...sale, method: e.target.value })}>
                  <option value="cash">كاش</option>
                  <option value="plan">تقسيط</option>
                </Select>
              </Field>
              <Field label="شروط التعاقد" className="sm:col-span-2">{saleInput("terms")}</Field>
              {sale.method === "plan" && (
                <>
                  <Field label="المقدم">{saleInput("downPayment", { ...money, required: false })}</Field>
                  <Field label="القسط الشهري">{saleInput("monthlyAmount", money)}</Field>
                  <Field label="عدد الأشهر">{saleInput("months", { type: "number", min: "1", max: "360", required: true })}</Field>
                  <Field label="أول قسط">{saleInput("firstDueDate", { type: "date", required: true })}</Field>
                  <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4">
                    إجمالي الخطة: {egp(planTotal)}
                    {Number(sale.price) > 0 && planTotal !== Number(sale.price) && ` (الفرق عن السعر ${egp(planTotal - Number(sale.price))})`}
                  </p>
                </>
              )}
            </Form>
          </Card>
          </div>

          <Card title="المبيعات">
            <Table
              headers={["العقد", "التاريخ", "الوحدة", "المشتري", "طريقة الدفع", "السعر", "المدفوع", "المتبقي", ""]}
              rows={sales.map((s) => ({
                key: s.id,
                cells: [s.contractNo ?? "-", s.date, s.unitNo,
                  s.customerId ? <Link className="text-indigo-700" to={`/customers/${s.customerId}`}>{s.buyer}</Link> : s.buyer, <Badge>{s.paymentMethod ?? "-"}</Badge>, egp(s.price), egp(paidFor(s).paid), egp(paidFor(s).left),
                  <div className="flex gap-2">
                    <Button small variant="secondary" onClick={() => void printContract(s.id)}>العقد</Button>
                    {s.receiptId && <Button small variant="secondary" onClick={() => void printReceipt(s.receiptId!)}>إيصال</Button>}
                    <ConfirmButton question={`حذف بيع الوحدة ${s.unitNo} وكل أقساطها وقيودها؟`} success="تم حذف البيع"
                      action={() => send(`/api/projects/${id}/sales/${s.id}`, "DELETE")}>حذف</ConfirmButton>
                  </div>],
              }))}
            />
          </Card>

          <Card title="الأقساط" actions={
            <div className="flex gap-2">
              <Select aria-label="تصفية الأقساط" className="!w-36" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="open">غير المسددة</option>
                <option value="due">المتأخرة</option>
                <option value="paid">المسددة</option>
                <option value="all">الكل</option>
              </Select>
              <Button variant="secondary" disabled={!installments.length} onClick={report}>طباعة التقرير</Button>
            </div>
          }>
            <Table
              headers={["الوحدة", "المشتري", "الاستحقاق", "المبلغ", "الحالة", ""]}
              rows={shown.map((i) => ({
                key: i.id,
                cells: [i.unitNo, i.buyer, i.dueDate, egp(i.amount),
                  i.paid ? <Badge tone="green">سدد {i.paidAt}</Badge> : isDue(i) ? <Badge tone="red">متأخر</Badge> : <Badge tone="amber">قادم</Badge>,
                  i.paid ? (
                    i.receiptId && <Button small variant="secondary" onClick={() => void printReceipt(i.receiptId!)}>إيصال</Button>
                  ) : (
                    <ConfirmButton variant="secondary" question={`تأكيد سداد ${egp(i.amount)} من ${i.buyer}؟`} success="تم تسجيل السداد"
                      action={() => send(`/api/installments/${i.id}/pay`, "POST", {})}>تسجيل السداد</ConfirmButton>
                  )],
              }))}
            />
          </Card>

          <Card title="تكاليف المشروع">
            <Form className="mb-5" submit="تسجيل التكلفة" success="تم تسجيل التكلفة"
              onSubmit={async () => {
                await send(`/api/projects/${id}/costs`, "POST", cost);
                setCost(newCost());
              }}>
              <Field label="النوع">
                <Select value={cost.type} onChange={(e) => setCost({ ...cost, type: e.target.value })}>
                  {Object.entries(costLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </Field>
              {cost.type === "other" && <Field label="حدد النوع">{costInput("customTypeLabel", { required: true })}</Field>}
              <Field label="المبلغ">{costInput("amount", money)}</Field>
              <Field label="التاريخ">{costInput("date", { type: "date", required: true })}</Field>
              <Field label="ملاحظة">{costInput("note")}</Field>
            </Form>
            <Table headers={["التاريخ", "النوع", "المبلغ", "ملاحظة"]}
              rows={costs.map((c) => ({ key: c.id, cells: [c.date, label(c), egp(c.amount), c.note] }))} />
          </Card>
        </>
      )}
    </>
  );
}
