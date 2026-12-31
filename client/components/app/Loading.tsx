import type { UseQueryResult } from "@tanstack/react-query";
import { Button } from "./ui";

export function Loading({ query }: { query: UseQueryResult<unknown> }) {
  if (query.isError) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-700">
        <p className="mb-3 text-sm">{(query.error as Error).message}</p>
        <Button variant="secondary" onClick={() => void query.refetch()}>إعادة المحاولة</Button>
      </div>
    );
  }
  return <p className="py-10 text-center text-slate-500">جارٍ التحميل...</p>;
}
