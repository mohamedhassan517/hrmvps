import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AccountingSnapshot } from "@shared/accounting";
import { api } from "./api";

export const useSnapshot = () =>
  useQuery({ queryKey: ["snapshot"], queryFn: () => api<AccountingSnapshot>("/api/accounting/snapshot") });

/** Sends a change, then reloads everything that may depend on it. */
export function useSend() {
  const client = useQueryClient();
  return async (path: string, method: string, body?: unknown) => {
    const result = await api(path, method, body);
    await client.invalidateQueries();
    return result;
  };
}
