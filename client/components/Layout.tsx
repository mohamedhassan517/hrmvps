import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { ArrowLeftRight, BarChart3, Building2, Contact, HandCoins, IdCard, LayoutDashboard, LogOut, Menu, Package, Settings, TrendingUp, UserCog, Users, X } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { roleLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

export default function Layout() {
  const { user, isFinance, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  const links = [
    { to: "/dashboard", label: "لوحة التحكم", icon: LayoutDashboard, show: true },
    { to: "/transactions", label: "المعاملات", icon: ArrowLeftRight, show: true },
    { to: "/inventory", label: "المخزون", icon: Package, show: true },
    { to: "/projects", label: "المشروعات", icon: Building2, show: true },
    { to: "/customers", label: "العملاء", icon: Contact, show: isFinance },
    { to: "/collections", label: "التحصيل", icon: HandCoins, show: isFinance },
    { to: "/hr", label: "الموارد البشرية", icon: IdCard, show: isFinance },
    { to: "/profit", label: "أرباح المشروعات", icon: TrendingUp, show: isFinance },
    { to: "/reports", label: "التقارير", icon: BarChart3, show: isFinance },
    { to: "/users", label: "المستخدمون", icon: Users, show: user!.role === "manager" },
    { to: "/settings", label: "الإعدادات", icon: Settings, show: user!.role === "manager" },
    { to: "/account", label: "حسابي", icon: UserCog, show: true },
  ].filter((l) => l.show && (!user!.mustChangePassword || l.to === "/account"));

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
        <span className="font-bold">نظام المحاسبة العقارية</span>
        <button type="button" aria-label="القائمة" onClick={() => setOpen(!open)}>
          {open ? <X /> : <Menu />}
        </button>
      </header>
      <aside
        className={cn(
          "flex-col bg-slate-900 text-slate-300 lg:sticky lg:top-0 lg:flex lg:h-screen lg:overflow-y-auto lg:w-64 lg:shrink-0",
          open ? "flex" : "hidden",
        )}
      >
        <div className="hidden items-center gap-3 px-5 py-5 lg:flex">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-white"><Building2 className="h-5 w-5" /></div>
          <div className="font-bold leading-tight text-white">نظام المحاسبة<br />العقارية</div>
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
                  isActive ? "bg-indigo-600 text-white" : "hover:bg-slate-800 hover:text-white")
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 p-4">
          <div className="text-sm font-medium text-white">{user!.name}</div>
          <div className="text-xs text-slate-400">{roleLabel[user!.role]}</div>
          <button type="button" onClick={() => void logout()} className="mt-3 flex items-center gap-2 text-sm hover:text-white">
            <LogOut className="h-4 w-4" /> تسجيل الخروج
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 lg:p-8">
        <div key={pathname} className="mx-auto max-w-6xl space-y-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
