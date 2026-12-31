import { Link, Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ProjectProfit } from "@shared/sales";
import { todayISO } from "@shared/finance";
import { api } from "@/lib/api";
import { downloadCsv, printSheets, type Sheet } from "@/lib/export";
import { egp, num } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Button, Card, PageHeader, Stat, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

export default function Profit() {
  const { isFinance } = useAuth();
  const query = useQuery({ queryKey: ["profit"], enabled: isFinance, queryFn: () => api<ProjectProfit[]>("/api/sales/profit") });
  if (!isFinance) return <Navigate to="/dashboard" replace />;
  if (!query.data) return <Loading query={query} />;
  const rows = query.data;
  const sum = (key: "salesValue" | "collected" | "outstanding" | "cost") => rows.reduce((a, r) => a + r[key], 0);
  const profit = (r: ProjectProfit) => r.salesValue - r.cost;
  const margin = (r: ProjectProfit) => (r.salesValue ? `${num(Math.round((profit(r) / r.salesValue) * 100))}%` : "-");

  const sheet: Sheet = {
    title: "أرباح المشروعات",
    subtitle: `حتى ${todayISO()}`,
    headers: ["المشروع", "المباع", "قيمة المبيعات", "المحصل", "المتبقي", "التكاليف", "الربح المتوقع", "النقدية (المحصل - التكاليف)", "قيمة الوحدات غير المباعة"],
    rows: rows.map((r) => [r.name, `${r.soldUnits} / ${r.totalUnits}`, egp(r.salesValue), egp(r.collected), egp(r.outstanding),
      egp(r.cost), egp(profit(r)), egp(r.collected - r.cost), egp(r.unsoldValue)]),
  };

  return (
    <>
      <PageHeader title="أرباح المشروعات" subtitle="الربح المتوقع = قيمة المبيعات - التكاليف المسجلة حتى الآن">
        <Button variant="secondary" onClick={() => printSheets(sheet.title, [sheet])}>طباعة / PDF</Button>
        <Button onClick={() => downloadCsv(sheet)}>تصدير Excel (CSV)</Button>
      </PageHeader>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="قيمة المبيعات" value={egp(sum("salesValue"))} />
        <Stat label="المحصل" value={egp(sum("collected"))} hint={`المتبقي ${egp(sum("outstanding"))}`} />
        <Stat label="التكاليف" value={egp(sum("cost"))} />
        <Stat label="الربح المتوقع" value={egp(sum("salesValue") - sum("cost"))} tone={sum("salesValue") >= sum("cost") ? "green" : "red"}
          hint={sum("salesValue") >= sum("cost") ? "ربح" : "خسارة"} />
      </div>
      {rows.length > 0 && (
        <Card title="المبيعات والتحصيل والتكاليف">
          <div dir="ltr" className="h-72">
            <ResponsiveContainer>
              <BarChart data={rows}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" fontSize={12} />
                <YAxis fontSize={12} width={80} tickFormatter={(v) => num(Number(v))} />
                <Tooltip formatter={(v) => egp(Number(v))} />
                <Legend />
                <Bar dataKey="salesValue" name="المبيعات" fill="#4f46e5" isAnimationActive={false} />
                <Bar dataKey="collected" name="المحصل" fill="#10b981" isAnimationActive={false} />
                <Bar dataKey="cost" name="التكاليف" fill="#f97316" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}
      <Card title="تفاصيل المشروعات">
        <Table headers={["المشروع", "المباع", "المبيعات", "المحصل", "التكاليف", "الربح المتوقع", "الهامش", "غير المباع"]}
          rows={rows.map((r) => ({
            key: r.id,
            cells: [<Link className="text-indigo-700" to={`/projects/${r.id}`}>{r.name}</Link>, `${r.soldUnits} / ${r.totalUnits}`,
              egp(r.salesValue), egp(r.collected), egp(r.cost),
              <Badge tone={profit(r) >= 0 ? "green" : "red"}>{egp(profit(r))}</Badge>, margin(r), egp(r.unsoldValue)],
          }))} />
      </Card>
    </>
  );
}
