import api from './api';
import type {
  ArenaOverview,
  BacktestResult,
  DecisionLogItem,
  IndexQuote,
  MonitorStatus,
  PositionItem,
  SelectionMode,
  StockQuote,
  StrategyPayload,
  UnifiedStrategy
} from '../types/arena';

export const getArenaOverview = async (range: 'all' | '3m' | '1m' | '1w' = 'all') => {
  const res = await api.get<ArenaOverview>('/arena/overview', { params: { range } });
  return res.data;
};

export const triggerArenaRound = async (payload?: {
  modelIds?: number[];
  selectionMode?: SelectionMode;
  symbols?: string[];
  preferLLM?: boolean;
  strictLLM?: boolean;
  fetchRealtime?: boolean;
}) => {
  return api.post('/arena/run-round', {
    preferLLM: true,
    strictLLM: false,
    fetchRealtime: true,
    ...(payload || {})
  });
};

export const getUnifiedStrategy = async () => {
  const res = await api.get<StrategyPayload>('/strategy');
  return res.data;
};

export const updateUnifiedStrategy = async (patch: Partial<UnifiedStrategy>) => {
  return api.put<UnifiedStrategy>('/strategy', patch);
};

export const lookupSymbol = async (code: string) => {
  return api.post<{
    code: string;
    tsCode: string;
    name: string;
    assetType: 'stock' | 'etf';
    price: number;
    change: number;
    changePercent: number;
    date: string;
    syncedBars: number;
  }>('/strategy/lookup-symbol', { code });
};

export const resetArenaWithStrategy = async (mode: 'clean' | 'demo_replay') => {
  return api.post('/strategy/reset-arena', { mode });
};

export const getMonitorStatus = async () => {
  const res = await api.get<MonitorStatus>('/monitor/status');
  return res.data;
};

export const toggleMonitor = async (enabled?: boolean) => {
  return api.post<MonitorStatus>('/monitor/toggle', enabled !== undefined ? { enabled } : {});
};

export const pollMonitorNow = async (allowTrigger: boolean = true) => {
  return api.post<MonitorStatus>('/monitor/poll-now', { allowTrigger });
};

export const getPositions = async (modelId?: number) => {
  const res = await api.get<PositionItem[]>('/arena/positions', {
    params: modelId ? { modelId } : undefined
  });
  return res.data;
};

export const getDecisions = async (params?: {
  modelId?: number;
  action?: string;
  page?: number;
  pageSize?: number;
}) => {
  const res = await api.get<{
    list: DecisionLogItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>('/arena/decisions', { params });
  return res.data;
};

export const getMarketIndices = async () => {
  const res = await api.get<Record<string, IndexQuote>>('/markets/indices');
  return res.data;
};

export const getMarketStocks = async () => {
  const res = await api.get<StockQuote[]>('/markets/stocks');
  return res.data;
};

export const syncMarketData = async () => {
  return api.post<{ syncedCount: number }>('/markets/sync');
};

export const runBacktest = async (payload: {
  modelIds?: number[];
  startDate?: string;
  endDate?: string;
  initialCapital?: number;
}) => {
  const res = await api.post<BacktestResult>('/backtest/run', payload);
  return res.data;
};
