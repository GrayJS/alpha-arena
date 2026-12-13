import { BaseProvider } from './providers/BaseProvider';
import { SiliconFlowProvider } from './providers/SiliconFlowProvider';
import { DashScopeProvider } from './providers/DashScopeProvider';
import { OpenAICompatibleProvider } from './providers/OpenAICompatibleProvider';
import { loadAIProvidersConfig, AIProviderConfig } from '../../config/aiProviders';
import logger from '../../utils/logger';

/**
 * AI 服务提供商工厂（每次动态读取环境变量配置，支持热更新且无 dotenv 时序问题）
 */
export class ProviderFactory {
  static createProvider(providerName: string, modelName: string): BaseProvider | null {
    try {
      const normalized = providerName.trim().toLowerCase();
      if (normalized === 'quant') {
        return null; // 内置量化引擎由 AIService 直接调用 QuantFallbackEngine
      }

      const providers = loadAIProvidersConfig();
      const providerConfig = providers[normalized];

      if (!providerConfig) {
        logger.warn(`未知的 AI 提供商: ${providerName}`);
        return null;
      }

      if (!providerConfig.enabled || !providerConfig.configured) {
        logger.debug(`提供商 ${providerName} 未启用或未配置有效 API 密钥，将回退至内置量化引擎`);
        return null;
      }

      const cfg = {
        apiKey: providerConfig.apiKey,
        baseUrl: providerConfig.baseUrl
      };

      switch (normalized) {
        case 'siliconflow':
          return new SiliconFlowProvider(cfg, modelName);
        case 'dashscope':
          return new DashScopeProvider(cfg, modelName);
        case 'deepseek':
          return new OpenAICompatibleProvider(cfg, modelName, 'DeepSeek 官方');
        case 'openai':
          return new OpenAICompatibleProvider(cfg, modelName, 'OpenAI 兼容网关');
        case 'gemini':
          return new OpenAICompatibleProvider(cfg, modelName, 'Google Gemini');
        default:
          return new OpenAICompatibleProvider(cfg, modelName, providerConfig.displayName);
      }
    } catch (error) {
      logger.error(`创建提供商失败 (${providerName}):`, error);
      return null;
    }
  }

  static getAvailableProviders(): AIProviderConfig[] {
    return Object.values(loadAIProvidersConfig());
  }

  static getProviderConfig(name: string): AIProviderConfig | undefined {
    return loadAIProvidersConfig()[name.trim().toLowerCase()];
  }
}
