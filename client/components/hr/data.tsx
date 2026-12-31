import { useQuery } from "@tanstack/react-query";
import type { EmployeeSummary } from "@shared/hr";
import { api } from "@/lib/api";
import { Field, Select } from "@/components/app/ui";

export const useEmployees = () =>
  useQuery({ queryKey: ["employees"], queryFn: () => api<EmployeeSummary[]>("/api/hr/employees") });

export function EmployeeSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data } = useEmployees();
  return (
    <Field label="الموظف">
      <Select required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">اختر الموظف</option>
        {data?.filter((e) => e.active).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </Select>
    </Field>
  );
}
