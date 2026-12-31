import { createContext, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AuthLoginResponse, SessionUser } from "@shared/api";
import { api, getToken, setToken } from "@/lib/api";

interface Auth {
  user: SessionUser | null;
  loading: boolean;
  isFinance: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<Auth | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const client = useQueryClient();

  useEffect(() => {
    if (!getToken()) return;
    api<{ user: SessionUser }>("/api/auth/me")
      .then((r) => setUser(r.user))
      .catch((e) => e.status === 401 && setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const value: Auth = {
    user,
    loading,
    isFinance: user?.role === "manager" || user?.role === "accountant",
    login: async (username, password) => {
      const res = await api<AuthLoginResponse>("/api/auth/login", "POST", { username, password });
      client.clear(); // never show the previous user's data
      setToken(res.token);
      setUser(res.user);
    },
    logout: async () => {
      await api("/api/auth/logout", "POST").catch(() => undefined);
      setToken(null);
      setUser(null);
      client.clear();
    },
    changePassword: async (currentPassword, newPassword) => {
      const res = await api<{ token: string }>("/api/auth/password", "POST", { currentPassword, newPassword });
      setToken(res.token);
      setUser((u) => u && { ...u, mustChangePassword: false });
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
