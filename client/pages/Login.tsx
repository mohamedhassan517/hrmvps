import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Building2 } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { Button, Field, Input } from "@/components/app/ui";

export default function Login() {
  const { user, login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/dashboard" replace />;

  return (
    <div className="grid min-h-screen place-items-center bg-slate-900 p-4">
      <form
        className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-8 shadow-xl"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await login(username, password);
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <div className="mb-2 flex flex-col items-center gap-3 text-center">
          <div className="grid h-12 w-12 place-items-center rounded-xl bg-indigo-600 text-white"><Building2 /></div>
          <h1 className="text-xl font-bold">نظام المحاسبة العقارية</h1>
        </div>
        <Field label="اسم المستخدم">
          <Input required autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label="كلمة المرور">
          <Input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? "جارٍ الدخول..." : "دخول"}</Button>
      </form>
    </div>
  );
}
