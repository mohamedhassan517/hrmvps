import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/providers/AuthProvider";
import { Button, PageHeader } from "@/components/app/ui";
import Employees from "@/components/hr/Employees";
import Attendance from "@/components/hr/Attendance";
import Leaves from "@/components/hr/Leaves";
import Advances from "@/components/hr/Advances";
import Payroll from "@/components/hr/Payroll";

const tabs = {
  employees: ["الموظفون", Employees],
  attendance: ["الحضور", Attendance],
  leaves: ["الإجازات", Leaves],
  advances: ["السلف", Advances],
  payroll: ["المرتبات", Payroll],
} as const;

export default function HR() {
  const { isFinance } = useAuth();
  const [tab, setTab] = useState<keyof typeof tabs>("employees");
  if (!isFinance) return <Navigate to="/dashboard" replace />;
  const Current = tabs[tab][1];
  return (
    <>
      <PageHeader title="الموارد البشرية" />
      <div className="flex flex-wrap gap-2">
        {Object.entries(tabs).map(([key, [label]]) => (
          <Button key={key} variant={key === tab ? "primary" : "secondary"} onClick={() => setTab(key as keyof typeof tabs)}>{label}</Button>
        ))}
      </div>
      <Current />
    </>
  );
}
