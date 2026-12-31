import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { Role, User } from "@shared/api";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { roleLabel } from "@/lib/format";
import { useAuth } from "@/providers/AuthProvider";
import { Badge, Button, Card, ConfirmButton, Field, Form, Input, PageHeader, Select, Table } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";

const blank = { username: "", name: "", email: "", role: "employee" as Role, password: "", active: true };

export default function UsersPage() {
  const { user } = useAuth();
  const send = useSend();
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const isManager = user!.role === "manager";
  const query = useQuery({ queryKey: ["users"], queryFn: () => api<User[]>("/api/users"), enabled: isManager });
  if (!isManager) return <Navigate to="/dashboard" replace />;
  if (!query.data) return <Loading query={query} />;

  const input = (key: "username" | "name" | "email" | "password", label: string, type = "text") => (
    <Field label={label}>
      <Input type={type} required={!(editing && key === "password")} minLength={key === "password" ? 8 : undefined}
        autoComplete={key === "password" ? "new-password" : "off"} disabled={editing !== null && key === "username"}
        value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </Field>
  );
  const stop = () => {
    setEditing(null);
    setForm(blank);
  };

  return (
    <>
      <PageHeader title="المستخدمون" />
      <Card title={editing ? "تعديل مستخدم" : "مستخدم جديد"} actions={editing && <Button small variant="secondary" onClick={stop}>إلغاء</Button>}>
        <Form className="lg:!grid-cols-3" submit={editing ? "حفظ التعديلات" : "إضافة المستخدم"} success="تم الحفظ"
          onSubmit={async () => {
            const { username, password, ...rest } = form;
            if (editing) await send(`/api/users/${editing}`, "PUT", { ...rest, password: password || undefined });
            else await send("/api/users", "POST", form);
            stop();
          }}>
          {input("username", "اسم المستخدم")}
          {input("name", "الاسم")}
          {input("email", "البريد الإلكتروني", "email")}
          {input("password", editing ? "كلمة مرور مؤقتة (اختياري)" : "كلمة مرور مؤقتة", "password")}
          <Field label="الدور">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {Object.entries(roleLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <label className="flex items-center gap-2 py-2 text-sm">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> نشط
          </label>
        </Form>
      </Card>
      <Card>
        <Table headers={["الاسم", "اسم المستخدم", "البريد", "الدور", "الحالة", ""]}
          rows={query.data.map((u) => ({
            key: u.id,
            cells: [u.name, u.username, u.email, roleLabel[u.role],
              <Badge tone={u.active ? "green" : "red"}>{u.active ? "نشط" : "معطل"}</Badge>,
              <div className="flex gap-2">
                <Button small variant="secondary" onClick={() => {
                  setEditing(u.id);
                  setForm({ username: u.username, name: u.name, email: u.email, role: u.role, active: u.active, password: "" });
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}>تعديل</Button>
                {u.id !== user!.id && (
                  <ConfirmButton question={`حذف ${u.name}؟`} success="تم الحذف" action={() => send(`/api/users/${u.id}`, "DELETE")}>حذف</ConfirmButton>
                )}
              </div>],
          }))} />
      </Card>
    </>
  );
}
