import api from './api';
import type { LeaderboardItem } from '../types/arena';

export type { LeaderboardItem };

export interface LeaderboardParams {
  sortBy?: 'return' | 'sharpe' | 'drawdown' | 'winRate' | 'alpha' | 'trades';
  sortOrder?: 'asc' | 'desc';
  period?: 'total' | '3m' | 'month' | 'week';
  riskProfile?: string;
}

export const getLeaderboard = async (params?: LeaderboardParams) => {
  const res = await api.get<LeaderboardItem[]>('/leaderboard', { params });
  return res.data;
};

export const getTopModels = async (
  params?: LeaderboardParams & { limit?: number }
) => {
  const res = await api.get<LeaderboardItem[]>('/leaderboard/top', { params });
  return res.data;
};
