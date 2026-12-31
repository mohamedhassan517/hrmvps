import { useState } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { Card, Field, Form, Input, PageHeader } from "@/components/app/ui";

export default function Account() {
  const { user, changePassword } = useAuth();
  const [form, setForm] = useState({ current: "", next: "", repeat: "" });
  const field = (key: keyof typeof form, label: string) => (
    <Field label={label}>
      <Input type="password" required minLength={key === "current" ? 1 : 8}
        autoComplete={key === "current" ? "current-password" : "new-password"}
        value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </Field>
  );

  return (
    <>
      <PageHeader title="حسابي" subtitle={`${user!.name} (${user!.username})`} />
      {user!.mustChangePassword && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          يجب تغيير كلمة المرور قبل استخدام النظام.
        </p>
      )}
      <Card title="تغيير كلمة المرور" className="max-w-md">
        <Form className="!grid-cols-1" submit="حفظ" success="تم تغيير كلمة المرور"
          onSubmit={async () => {
            if (form.next !== form.repeat) throw new Error("كلمتا المرور غير متطابقتين");
            await changePassword(form.current, form.next);
            setForm({ current: "", next: "", repeat: "" });
          }}>
          {field("current", "كلمة المرور الحالية")}
          {field("next", "كلمة المرور الجديدة (8 أحرف على الأقل)")}
          {field("repeat", "تأكيد كلمة المرور الجديدة")}
        </Form>
      </Card>
    </>
  );
}
