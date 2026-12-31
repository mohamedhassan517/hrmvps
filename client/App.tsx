import "./global.css";

import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider, useAuth } from "@/providers/AuthProvider";
import Layout from "@/components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Transactions from "./pages/Transactions";
import Inventory from "./pages/Inventory";
import Projects from "./pages/Projects";
import Project from "./pages/Project";
import Reports from "./pages/Reports";
import UsersPage from "./pages/Users";
import Account from "./pages/Account";
import Customers from "./pages/Customers";
import Customer from "./pages/Customer";
import Collections from "./pages/Collections";
import Profit from "./pages/Profit";
import HR from "./pages/HR";
import Settings from "./pages/Settings";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15_000 } } });

function Protected() {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <div className="p-8 text-center text-slate-500">جارٍ التحميل...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword && pathname !== "/account") return <Navigate to="/account" replace />;
  return <Layout />;
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
      <Toaster theme="light" position="top-center" richColors />
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/login" element={<Login />} />
            <Route element={<Protected />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/transactions" element={<Transactions />} />
              <Route path="/inventory" element={<Inventory />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/projects/:id" element={<Project />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/customers" element={<Customers />} />
              <Route path="/customers/:id" element={<Customer />} />
              <Route path="/collections" element={<Collections />} />
              <Route path="/profit" element={<Profit />} />
              <Route path="/hr" element={<HR />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/users" element={<UsersPage />} />
              <Route path="/account" element={<Account />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
  </QueryClientProvider>,
);
