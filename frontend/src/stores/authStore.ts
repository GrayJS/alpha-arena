import { create } from 'zustand';
import type { AuthUser } from '../types/arena';
import { getStoredToken, setStoredToken } from '../services/api';
import * as authService from '../services/authService';

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  initialized: boolean;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  hydrate: () => Promise<void>;
  login: (account: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: getStoredToken(),
  initialized: false,
  authModalOpen: false,

  openAuthModal: () => set({ authModalOpen: true }),
  closeAuthModal: () => set({ authModalOpen: false }),

  hydrate: async () => {
    const token = getStoredToken();
    if (!token) {
      set({ user: null, token: null, initialized: true });
      return;
    }
    try {
      const user = await authService.getCurrentUser();
      set({ user, token, initialized: true });
    } catch {
      setStoredToken(null);
      set({ user: null, token: null, initialized: true });
    }
  },

  login: async (account: string, password: string) => {
    const data = await authService.login(account, password);
    setStoredToken(data.token);
    set({ user: data.user, token: data.token, authModalOpen: false });
  },

  register: async (username: string, email: string, password: string) => {
    const data = await authService.register(username, email, password);
    setStoredToken(data.token);
    set({ user: data.user, token: data.token, authModalOpen: false });
  },

  logout: () => {
    setStoredToken(null);
    set({ user: null, token: null });
  }
}));
