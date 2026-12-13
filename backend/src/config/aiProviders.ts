/**
 * AI 服务提供商配置（懒加载环境变量，同步 2026 年 12 月各家最新正式 API 模型 ID）
 */

export interface AIProviderConfig {
  name: string;
  displayName: string;
  apiKey: string;
  baseUrl: string;
  models: string[];
  enabled: boolean;
  configured: boolean;
  requiresKey: boolean;
}

export interface ModelConfig {
  provider: string;
  providerDisplayName: string;
  modelName: string;
  displayName: string;
  enabled: boolean;
  configured: boolean;
}

function parseModels(envVar?: string, defaults: string[] = []): string[] {
  if (envVar && envVar.trim()) {
    const custom = envVar
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    return Array.from(new Set([...defaults, ...custom]));
  }
  return defaults;
}

function isRealApiKey(key?: string): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return !lower.startsWith('your-') && !lower.startsWith('your_') && lower !== 'changeme';
}

const MODEL_DISPLAY_NAMES: Record<string, Record<string, string>> = {
  siliconflow: {
    'deepseek-ai/DeepSeek-V4-Pro': 'DeepSeek-V4-Pro 旗舰推理',
    'deepseek-ai/DeepSeek-V4.1-Flash': 'DeepSeek-V4.1-Flash 高速多模态',
    'Qwen/Qwen3.8-27B': 'Qwen3.8-27B',
    'Qwen/Qwen3.5-35B-A3B': 'Qwen3.5-35B-A3B MoE',
    'zai-org/GLM-5.3': '智谱 GLM-5.3 旗舰',
    'zai-org/GLM-5.3-Flash': '智谱 GLM-5.3-Flash',
    'Moonshot AI/Kimi-K3.1-Pro': 'Kimi-K3.1-Pro',
    'MiniMaxAI/MiniMax-M3.1-Flash': 'MiniMax-M3.1-Flash',
    'stepfun-ai/Step-3.5-Flash': 'Step-3.5-Flash'
  },
  dashscope: {
    'qwen4-max': '通义千问 Qwen4-Max 旗舰',
    'qwen3.7-plus': '通义千问 Qwen3.7-Plus 主力',
    'qwen3.8-flash': '通义千问 Qwen3.8-Flash 高速',
    'qwen3.6-flash': '通义千问 Qwen3.6-Flash',
    'qwen-max': 'Qwen-Max (滚动别名)',
    'qwen-plus': 'Qwen-Plus (滚动别名)',
    'deepseek-v4-pro': 'DeepSeek-V4-Pro (百炼托管)',
    'deepseek-v4-flash': 'DeepSeek-V4-Flash (百炼托管)',
    'glm-5.4': 'GLM-5.4 (百炼托管)',
    'kimi-k3.1-pro': 'Kimi-K3.1-Pro (百炼托管)'
  },
  deepseek: {
    'deepseek-v4-pro': 'DeepSeek-V4-Pro (官方旗舰推理)',
    'deepseek-flash': 'DeepSeek-V4.1-Flash (官方高速)'
  },
  openai: {
    'gpt-6.3-astra': 'GPT-6.3 Astra (OpenAI 顶级旗舰)',
    'gpt-6.2-sol': 'GPT-6.2 Sol (OpenAI 均衡主力)',
    'gpt-6.1-terra': 'GPT-6.1 Terra (OpenAI 高速)',
    'gpt-6-luna': 'GPT-6 Luna (OpenAI 轻量)',
    'claude-opus-5-5': 'Claude Opus 5.5 (兼容网关)',
    'claude-sonnet-5-5': 'Claude Sonnet 5.5 (兼容网关)',
    'claude-fable-5-2': 'Claude Fable 5.2 (兼容网关)',
    'claude-haiku-5-5': 'Claude Haiku 5.5 (兼容网关)'
  },
  gemini: {
    'gemini-4-carbon': 'Gemini 4 Carbon (最强推理旗舰)',
    'gemini-4-neon': 'Gemini 4 Neon (前沿智能+高速)',
    'gemini-4-argon': 'Gemini 4 Argon (高效推理)',
    'gemini-4-hydrogen': 'Gemini 4 Hydrogen (高性价比智能体)',
    'gemini-3.8-flash': 'Gemini 3.8 Flash',
    'gemini-3.6-flash': 'Gemini 3.6 Flash',
    'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite'
  },
  quant: {
    'balanced-factor': '内置均衡量化基线',
    'momentum-alpha': '内置动量量化基线',
    'value-defensive': '内置价值量化基线'
  }
};

export function loadAIProvidersConfig(): Record<string, AIProviderConfig> {
  const sfKey = (process.env.SILICONFLOW_API_KEY || '').trim();
  const dsKey = (process.env.DASHSCOPE_API_KEY || '').trim();
  const deepseekKey = (process.env.DEEPSEEK_API_KEY || '').trim();
  const openaiKey = (process.env.OPENAI_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();

  return {
    siliconflow: {
      name: 'siliconflow',
      displayName: '硅基流动 (SiliconFlow)',
      apiKey: sfKey,
      baseUrl: (process.env.SILICONFLOW_BASE_URL || 'https://api.siliconflow.cn/v1').replace(/\/+$/, ''),
      models: parseModels(process.env.SILICONFLOW_MODELS, [
        'deepseek-ai/DeepSeek-V4-Pro',
        'deepseek-ai/DeepSeek-V4.1-Flash',
        'Qwen/Qwen3.8-27B',
        'Qwen/Qwen3.5-35B-A3B',
        'zai-org/GLM-5.3',
        'zai-org/GLM-5.3-Flash',
        'Moonshot AI/Kimi-K3.1-Pro',
        'MiniMaxAI/MiniMax-M3.1-Flash',
        'stepfun-ai/Step-3.5-Flash'
      ]),
      enabled: process.env.SILICONFLOW_ENABLED === 'true',
      configured: isRealApiKey(sfKey),
      requiresKey: true
    },
    dashscope: {
      name: 'dashscope',
      displayName: '阿里云百炼 (DashScope)',
      apiKey: dsKey,
      baseUrl: (
        process.env.DASHSCOPE_BASE_URL ||
        'https://dashscope.aliyuncs.com/compatible-mode/v1'
      ).replace(/\/+$/, ''),
      models: parseModels(process.env.DASHSCOPE_MODELS, [
        'qwen4-max',
        'qwen3.7-plus',
        'qwen3.8-flash',
        'qwen3.6-flash',
        'qwen-max',
        'qwen-plus',
        'deepseek-v4-pro',
        'deepseek-v4-flash',
        'glm-5.4',
        'kimi-k3.1-pro'
      ]),
      enabled: process.env.DASHSCOPE_ENABLED === 'true',
      configured: isRealApiKey(dsKey),
      requiresKey: true
    },
    deepseek: {
      name: 'deepseek',
      displayName: 'DeepSeek 官方',
      apiKey: deepseekKey,
      baseUrl: (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, ''),
      models: parseModels(process.env.DEEPSEEK_MODELS, [
        'deepseek-v4-pro',
        'deepseek-flash'
      ]),
      enabled: process.env.DEEPSEEK_ENABLED === 'true',
      configured: isRealApiKey(deepseekKey),
      requiresKey: true
    },
    openai: {
      name: 'openai',
      displayName: 'OpenAI / Claude / 兼容网关',
      apiKey: openaiKey,
      baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      models: parseModels(process.env.OPENAI_MODELS, [
        'gpt-6.3-astra',
        'gpt-6.2-sol',
        'gpt-6.1-terra',
        'gpt-6-luna',
        'claude-opus-5-5',
        'claude-sonnet-5-5',
        'claude-fable-5-2',
        'claude-haiku-5-5'
      ]),
      enabled: process.env.OPENAI_ENABLED === 'true',
      configured: isRealApiKey(openaiKey),
      requiresKey: true
    },
    gemini: {
      name: 'gemini',
      displayName: 'Google Gemini',
      apiKey: geminiKey,
      baseUrl: (
        process.env.GEMINI_BASE_URL ||
        'https://generativelanguage.googleapis.com/v1beta/openai'
      ).replace(/\/+$/, ''),
      models: parseModels(process.env.GEMINI_MODELS, [
        'gemini-4-carbon',
        'gemini-4-neon',
        'gemini-4-argon',
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.6-flash',
        'gemini-3.5-flash-lite'
      ]),
      enabled: process.env.GEMINI_ENABLED === 'true',
      configured: isRealApiKey(geminiKey),
      requiresKey: true
    },
    quant: {
      name: 'quant',
      displayName: '内置量化基线（免 Key）',
      apiKey: 'local',
      baseUrl: 'local://quant-engine',
      models: ['balanced-factor', 'momentum-alpha', 'value-defensive'],
      enabled: true,
      configured: true,
      requiresKey: false
    }
  };
}

export function loadModelsConfig(): ModelConfig[] {
  const providers = loadAIProvidersConfig();
  const models: ModelConfig[] = [];

  for (const [providerName, provider] of Object.entries(providers)) {
    const displayNames = MODEL_DISPLAY_NAMES[providerName] || {};
    for (const modelName of provider.models) {
      models.push({
        provider: providerName,
        providerDisplayName: provider.displayName,
        modelName,
        displayName: displayNames[modelName] || modelName,
        enabled: provider.enabled,
        configured: provider.configured
      });
    }
  }

  return models;
}

export function getEnabledProviders(): AIProviderConfig[] {
  const providers = loadAIProvidersConfig();
  return Object.values(providers).filter((p) => p.enabled && p.configured);
}

export function getAllProviders(): AIProviderConfig[] {
  return Object.values(loadAIProvidersConfig());
}

export function getAvailableModels(): ModelConfig[] {
  return loadModelsConfig();
}
