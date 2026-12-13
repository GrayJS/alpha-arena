import api from './api';
import type { TradeItem } from '../types/arena';

export interface NavPoint {
  date: string;
  nav: number;
  benchmarkNav: number | null;
  drawdown: number;
  navChange: number;
  navChangePercent: number;
  totalAssets: number;
  cash: number;
  positions: number;
}

export interface NavDataResponse {
  list: NavPoint[];
  stats: {
    initialNav: string;
    currentNav: string;
    totalReturn: string;
    totalReturnNum: number;
    annualizedReturn: number;
    alpha: number;
    sharpeRatio: number;
    maxDrawdown: number;
    period: number;
  };
}

export interface TradeStats {
  totalTrades: number;
  buyTrades: number;
  sellTrades: number;
  totalPnL: number;
  totalFees: number;
  winningTrades: number;
  losingTrades: number;
  winRate: string;
  winRateNum: number;
  profitFactor: number;
  averagePnL: number;
}

export const getNavData = async (modelId: number, startDate?: string, endDate?: string) => {
  const params: Record<string, string> = {};
  if (startDate) params.startDate = startDate;
  if (endDate) params.endDate = endDate;
  const res = await api.get<NavDataResponse>(`/accounts/${modelId}/nav`, { params });
  return res.data;
};

export const compareModels = async (params: {
  modelIds?: string;
  startDate?: string;
  endDate?: string;
}) => {
  const res = await api.get<
    Record<number, Array<{ date: string; nav: number; totalAssets: number; modelName: string; color: string }>>
  >('/accounts/compare', { params });
  return res.data;
};

export const getCurrentAccount = async (modelId: number) => {
  const res = await api.get(`/accounts/${modelId}/current`);
  return res.data;
};

export const getTrades = async (params?: {
  modelId?: number;
  stockCode?: string;
  action?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  pageSize?: number;
}) => {
  const res = await api.get<{
    list: TradeItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>('/trades', { params });
  return res.data;
};

export const getTradeStats = async (modelId: number) => {
  const res = await api.get<TradeStats>(`/trades/stats/${modelId}`);
  return res.data;
};
