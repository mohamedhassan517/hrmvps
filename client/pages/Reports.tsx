import { useState } from "react";
import { Navigate } from "react-router-dom";
import type { Transaction } from "@shared/accounting";
import { todayISO, totals } from "@shared/finance";
import { useSnapshot } from "@/lib/data";
import { downloadCsv, printSheets, type Sheet } from "@/lib/export";
import { describe, egp, num } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Button, Card, Field, Input, PageHeader, Select, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

// Earlier versions saved salaries as expenses, so find those by their description.
const isOldSalary = (t: Transaction) =>
  t.type === "expense" && t.source === "manual" && /راتب|مرتبات|salary/i.test(t.description);

const kinds = {
  profit: "الأرباح والخسائر",
  revenue: "الإيرادات",
  expense: "المصروفات",
  salaries: "المرتبات",
  project: "تقرير مشروع",
  inventory: "المخزون",
};

export default function Reports() {
  const { isFinance } = useAuth();
  const query = useSnapshot();
  const [kind, setKind] = useState<keyof typeof kinds>("profit");
  const [from, setFrom] = useState(`${todayISO().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayISO);
  const [projectId, setProjectId] = useState("");
  if (!isFinance) return <Navigate to="/dashboard" replace />;
  if (!query.data) return <Loading query={query} />;
  const { transactions, items, projects, costs, sales } = query.data;

  const within = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date >= from && x.date <= to);
  const period = `الفترة من ${from} إلى ${to}`;

  const build = (): Sheet => {
    const title = kinds[kind];
    if (kind === "inventory") {
      return { title, subtitle: `الأرصدة الحالية بتاريخ ${todayISO()}`, headers: ["المادة", "الكمية", "الوحدة", "الحد الأدنى", "القيمة"],
        rows: items.map((i) => [i.name, num(i.quantity), i.unit, num(i.min), egp(i.quantity * i.avgCost)]) };
    }
    if (kind === "profit") {
      const t = totals(within(transactions));
      return { title, subtitle: period, headers: ["البند", "القيمة"], rows: [
        ["إجمالي الإيرادات", egp(t.revenue)], ["إجمالي المصروفات", egp(t.expenses)],
        ["منها المرتبات", egp(t.salaries)], ["صافي الربح", egp(t.profit)]] };
    }
    if (kind === "project") {
      const p = projects.find((x) => x.id === projectId);
      const spent = within(costs.filter((c) => c.projectId === projectId)).reduce((a, c) => a + c.amount, 0);
      const sold = within(sales.filter((s) => s.projectId === projectId));
      const value = sold.reduce((a, s) => a + s.price, 0);
      return { title: p ? `${title}: ${p.name}` : title, subtitle: period, headers: ["البند", "القيمة"], rows: p ? [
        ["الموقع", p.location], ["عدد الوحدات", p.units], ["وحدات مباعة في الفترة", sold.length],
        ["قيمة المبيعات", egp(value)], ["التكاليف", egp(spent)], ["الفرق", egp(value - spent)]] : [] };
    }
    const list = within(transactions).filter(
      (t) => t.approved && t.source !== "inventory_receipt" &&
        (kind === "expense" ? t.type !== "revenue"
        : kind === "salaries" ? t.type === "salaries" || isOldSalary(t)
        : t.type === kind),
    );
    return { title, subtitle: period, headers: ["التاريخ", "الوصف", "المبلغ"],
      rows: [...list.map((t) => [t.date, describe(t.description), egp(t.amount)]),
        ["", "الإجمالي", egp(list.reduce((a, t) => a + t.amount, 0))]] };
  };
  const sheet = build();

  return (
    <>
      <PageHeader title="التقارير" subtitle="تشمل المعاملات المعتمدة فقط">
        <Button variant="secondary" onClick={() => printSheets(sheet.title, [sheet])}>طباعة / PDF</Button>
        <Button onClick={() => downloadCsv(sheet)}>تصدير Excel (CSV)</Button>
      </PageHeader>
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="نوع التقرير">
            <Select value={kind} onChange={(e) => setKind(e.target.value as keyof typeof kinds)}>
              {Object.entries(kinds).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          {kind === "project" && (
            <Field label="المشروع">
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">اختر المشروع</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
          )}
          {kind !== "inventory" && (
            <>
              <Field label="من"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
              <Field label="إلى"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            </>
          )}
        </div>
      </Card>
      <Card title={sheet.title}>
        <Table headers={sheet.headers} rows={sheet.rows.map((r, i) => ({ key: String(i), cells: r }))}
          empty={kind === "project" ? "اختر مشروعاً" : "لا توجد بيانات"} />
      </Card>
    </>
  );
}
