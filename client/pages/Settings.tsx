import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { Settings } from "@shared/sales";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { useAuth } from "@/providers/AuthProvider";
import { Card, Field, Form, Input, PageHeader } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

export default function SettingsPage() {
  const { user } = useAuth();
  const manager = user!.role === "manager";
  const query = useQuery({ queryKey: ["settings"], enabled: manager, queryFn: () => api<Settings>("/api/sales/settings") });
  if (!manager) return <Navigate to="/dashboard" replace />;
  if (!query.data) return <Loading query={query} />;
  return <Editor initial={query.data} />;
}

function Editor({ initial }: { initial: Settings }) {
  const send = useSend();
  const [f, setF] = useState(initial);
  const input = (key: keyof Settings) => <Input value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />;
  return (
    <>
      <PageHeader title="إعدادات الشركة" subtitle="تظهر في العقود والإيصالات" />
      <Card>
        <Form submit="حفظ الإعدادات" success="تم الحفظ" onSubmit={() => send("/api/sales/settings", "PUT", f)}>
          <Field label="اسم الشركة">{input("companyName")}</Field>
          <Field label="العنوان">{input("companyAddress")}</Field>
          <Field label="الهاتف">{input("companyPhone")}</Field>
          <Field label="شروط العقد (كل شرط في سطر)" className="sm:col-span-2 lg:col-span-4">
            <textarea rows={8} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              value={f.contractTerms} onChange={(e) => setF({ ...f, contractTerms: e.target.value })} />
          </Field>
        </Form>
        <p className="mt-3 text-xs text-slate-500">نص العقد نموذج مبدئي. راجعه مع محامٍ قبل استخدامه.</p>
      </Card>
    </>
  );
}
