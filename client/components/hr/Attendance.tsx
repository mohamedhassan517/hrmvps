import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AttendanceStatus, EmployeeSummary } from "@shared/hr";
import { todayISO } from "@shared/finance";
import { api } from "@/lib/api";
import { useSend } from "@/lib/data";
import { attendanceLabel } from "@/lib/format";
import { Button, Card, Input, Select, Table, run } from "@/components/app/ui";
import { Loading } from "@/components/app/Loading";
import { useEmployees } from "./data";

export default function Attendance() {
  const [date, setDate] = useState(todayISO);
  const employees = useEmployees();
  const saved = useQuery({
    queryKey: ["attendance", date], enabled: Boolean(date),
    queryFn: () => api<Record<string, AttendanceStatus>>(`/api/hr/attendance?date=${date}`),
  });
  return (
    <Card title="الحضور اليومي" actions={<Input aria-label="التاريخ" type="date" className="!w-44" value={date} onChange={(e) => setDate(e.target.value)} />}>
      {!employees.data ? <Loading query={employees} /> : !saved.data ? <Loading query={saved} /> : (
        <Sheet key={date} date={date} saved={saved.data}
          employees={employees.data.filter((e) => e.active && e.hireDate <= date)} />
      )}
    </Card>
  );
}

function Sheet({ date, saved, employees }: { date: string; saved: Record<string, AttendanceStatus>; employees: EmployeeSummary[] }) {
  const send = useSend();
  const [marks, setMarks] = useState(saved);
  const [busy, setBusy] = useState(false);
  const status = (id: string): AttendanceStatus => marks[id] ?? "present";
  return (
    <>
      <p className="mb-3 text-xs text-slate-500">
        {Object.keys(saved).length ? "تم تسجيل حضور هذا اليوم، ويمكن تعديله." : "لم يسجل حضور هذا اليوم بعد. الأيام غير المسجلة تعتبر حضوراً."}
      </p>
      <Table headers={["الموظف", "الحالة"]} rows={employees.map((e) => ({
        key: e.id,
        cells: [e.name,
          <Select aria-label={e.name} className="!w-40" value={status(e.id)} onChange={(x) => setMarks({ ...marks, [e.id]: x.target.value as AttendanceStatus })}>
            {Object.entries(attendanceLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>],
      }))} empty="لا يوجد موظفون في هذا التاريخ" />
      {employees.length > 0 && (
        <Button className="mt-4" disabled={busy} onClick={async () => {
          setBusy(true);
          await run(() => send("/api/hr/attendance", "PUT", { date, records: employees.map((e) => ({ employeeId: e.id, status: status(e.id) })) }), "تم حفظ الحضور");
          setBusy(false);
        }}>حفظ الحضور</Button>
      )}
    </>
  );
}
