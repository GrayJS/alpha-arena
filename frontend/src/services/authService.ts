import api from './api';
import type { AuthUser } from '../types/arena';

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export const login = async (account: string, password: string) => {
  const res = await api.post<AuthResponse>('/auth/login', { account, password });
  return res.data;
};

export const register = async (username: string, email: string, password: string) => {
  const res = await api.post<AuthResponse>('/auth/register', { username, email, password });
  return res.data;
};

export const getCurrentUser = async () => {
  const res = await api.get<AuthUser>('/auth/me');
  return res.data;
};
