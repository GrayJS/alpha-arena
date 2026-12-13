import api from './api';
import type { AIAnalysisResult, AIProviderInfo, ModelEntity } from '../types/arena';

export type Model = ModelEntity;

export const getModels = async (params?: {
  page?: number;
  pageSize?: number;
  isActive?: boolean;
  riskProfile?: string;
}) => {
  const res = await api.get<{
    list: ModelEntity[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>('/models', { params });
  return res.data;
};

export const getModelById = async (id: number) => {
  const res = await api.get<ModelEntity>(`/models/${id}`);
  return res.data;
};

export const createModel = async (payload: Partial<ModelEntity>) => {
  const res = await api.post<ModelEntity>('/models', payload);
  return res.data;
};

export const updateModel = async (id: number, payload: Partial<ModelEntity>) => {
  const res = await api.put<ModelEntity>(`/models/${id}`, payload);
  return res.data;
};

export const toggleModel = async (id: number) => {
  const res = await api.patch<ModelEntity>(`/models/${id}/toggle`);
  return res.data;
};

export const deleteModel = async (id: number) => {
  const res = await api.delete<{ id: number }>(`/models/${id}`);
  return res.data;
};

export const getAIProviders = async () => {
  const res = await api.get<AIProviderInfo[]>('/ai/providers');
  return res.data;
};

export const analyzeStock = async (payload: {
  modelId: number;
  stockCode: string;
  stockName?: string;
  currentPrice?: number;
  preferLLM?: boolean;
}) => {
  const res = await api.post<AIAnalysisResult>('/ai/analyze', payload);
  return res.data;
};

export const validateModelAI = async (modelId: number) => {
  return api.post<{ modelId: number; connected: boolean }>('/ai/init', { modelId });
};
