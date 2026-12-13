import axios from 'axios';
import type { AxiosInstance, AxiosRequestConfig } from 'axios';
import type { ApiResponse } from '../types/arena';

export type { ApiResponse };

const TOKEN_STORAGE_KEY = 'alpha_arena_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * 统一 API 客户端
 * 响应拦截器自动解包 AxiosResponse，所有方法返回标准 ApiResponse<T>；
 * 同时提供 unwrap 方法直接获取业务 data，杜绝双重 .data 解包错误。
 */
class ApiClient {
  private instance: AxiosInstance;

  constructor(baseURL = '/api') {
    this.instance = axios.create({
      baseURL,
      timeout: 35000,
      headers: {
        'Content-Type': 'application/json'
      }
    });

    this.instance.interceptors.request.use((config) => {
      const token = getStoredToken();
      if (token) {
        config.headers = config.headers || {};
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    });

    this.instance.interceptors.response.use(
      (response) => response.data,
      (error) => {
        if (error.response?.data) {
          return Promise.reject(error.response.data);
        }
        return Promise.reject({
          code: -1,
          message: error.message || '网络请求失败，请检查后端服务是否启动'
        });
      }
    );
  }

  get<T = any>(url: string, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    return this.instance.get(url, config) as unknown as Promise<ApiResponse<T>>;
  }

  post<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    return this.instance.post(url, data, config) as unknown as Promise<ApiResponse<T>>;
  }

  put<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    return this.instance.put(url, data, config) as unknown as Promise<ApiResponse<T>>;
  }

  patch<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    return this.instance.patch(url, data, config) as unknown as Promise<ApiResponse<T>>;
  }

  delete<T = any>(url: string, config?: AxiosRequestConfig): Promise<ApiResponse<T>> {
    return this.instance.delete(url, config) as unknown as Promise<ApiResponse<T>>;
  }
}

const api = new ApiClient();
export default api;
