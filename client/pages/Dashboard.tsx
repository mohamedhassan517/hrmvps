import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { addMonthsISO, todayISO, totals } from "@shared/finance";
import { useSnapshot } from "@/lib/data";
import { egp, num } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Card, PageHeader, Stat, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

export default function Dashboard() {
  const { user, isFinance } = useAuth();
  const query = useSnapshot();
  if (!query.data) return <Loading query={query} />;
  const { transactions, items, projects, sales, due } = query.data;

  const all = totals(transactions);
  const pending = transactions.filter((t) => !t.approved).length;
  const low = items.filter((i) => i.quantity <= i.min);
  const months = Array.from({ length: 6 }, (_, i) => addMonthsISO(`${todayISO().slice(0, 7)}-01`, i - 5).slice(0, 7));
  const chart = months.map((month) => {
    const t = totals(transactions.filter((x) => x.date.startsWith(month)));
    return { month, "الإيرادات": t.revenue, "المصروفات": t.expenses };
  });
  const dueTotal = due.reduce((a, i) => a + i.amount, 0);

  return (
    <>
      <PageHeader title={`مرحباً، ${user!.name}`} subtitle="ملخص الأداء (المعاملات المعتمدة فقط)" />

      {isFinance ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="إجمالي الإيرادات" value={egp(all.revenue)} />
            <Stat label="إجمالي المصروفات" value={egp(all.expenses)} hint={`منها مرتبات ${egp(all.salaries)}`} />
            <Stat label="صافي الربح" value={egp(all.profit)} tone={all.profit < 0 ? "red" : "green"} hint={all.profit < 0 ? "خسارة" : "ربح"} />
            <Stat label="أقساط متأخرة" value={egp(dueTotal)} tone={due.length ? "red" : "green"} hint={`${due.length} قسط`} />
          </div>

          <Card title="الإيرادات والمصروفات خلال 6 أشهر">
            <div className="h-72" dir="ltr">
              <ResponsiveContainer>
                <BarChart data={chart}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis fontSize={12} width={70} tickFormatter={num} />
                  <Tooltip formatter={(v: number) => num(v)} />
                  <Legend />
                  <Bar dataKey="الإيرادات" fill="#4f46e5" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="المصروفات" fill="#f97316" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card title="الأقساط المستحقة" actions={pending > 0 && <Link to="/transactions"><Badge tone="amber">{pending} معاملة بانتظار الاعتماد</Badge></Link>}>
            <Table
              headers={["المشروع", "الوحدة", "المشتري", "تاريخ الاستحقاق", "المبلغ"]}
              empty="لا توجد أقساط مستحقة"
              rows={due.slice(0, 8).map((i) => ({
                key: i.id,
                cells: [<Link className="text-indigo-700 hover:underline" to={`/projects/${i.projectId}`}>{i.projectName}</Link>,
                  i.unitNo, i.buyer, i.dueDate, egp(i.amount)],
              }))}
            />
          </Card>
        </>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="المشروعات" value={num(projects.length)} />
          <Stat label="مواد المخزن" value={num(items.length)} />
          <Stat label="معاملاتي بانتظار الاعتماد" value={num(pending)} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="مواد وصلت للحد الأدنى">
          <Table headers={["المادة", "المتاح", "الحد الأدنى"]} empty="المخزون في وضع جيد"
            rows={low.map((i) => ({ key: i.id, cells: [i.name, <Badge tone="red">{num(i.quantity)} {i.unit}</Badge>, num(i.min)] }))} />
        </Card>
        {isFinance && (
          <Card title="مبيعات المشروعات">
            <Table headers={["المشروع", "المباع", "قيمة المبيعات"]}
              rows={projects.map((p) => {
                const sold = sales.filter((s) => s.projectId === p.id);
                return { key: p.id, cells: [p.name, `${sold.length} / ${p.units}`, egp(sold.reduce((a, s) => a + s.price, 0))] };
              })} />
          </Card>
        )}
      </div>
    </>
  );
}
