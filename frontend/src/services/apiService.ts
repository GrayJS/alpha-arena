import api from './api';
import type { ApiResponse, TradeItem } from '../types/arena';

export type { ApiResponse };
export default api;

export const getTrades = async (params?: Record<string, any>) => {
  const res = await api.get<{
    list: TradeItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>('/trades', { params });
  return res.data;
};
