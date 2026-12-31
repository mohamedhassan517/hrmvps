const TOKEN = "auth_token";

export const getToken = () => localStorage.getItem(TOKEN);
export const setToken = (token: string | null) =>
  token ? localStorage.setItem(TOKEN, token) : localStorage.removeItem(TOKEN);

export class ApiFailure extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getToken();
  const base = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") ?? "";
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw new ApiFailure(0, "تعذر الاتصال بالخادم");
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // An expired session sends the user back to the login page.
    if (res.status === 401 && token && !path.startsWith("/api/auth/")) {
      setToken(null);
      window.location.assign("/login");
    }
    throw new ApiFailure(res.status, data?.error ?? "حدث خطأ غير متوقع");
  }
  return data as T;
}
