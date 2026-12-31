/**
 * Shared code between client and server
 * Useful to share types between client and server
 * and/or small pure JS functions that can be used on both client and server
 */

export type Role = "manager" | "accountant" | "employee";

export interface User {
  id: string;
  username: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}

export interface SessionUser extends User {
  mustChangePassword: boolean;
}

export interface AuthLoginResponse {
  token: string;
  user: SessionUser;
}

export interface ApiError {
  error: string;
}
