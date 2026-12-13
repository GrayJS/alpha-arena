/**
 * AI 服务封装类
 * 统一路由多模型提供商，支持模式一（单标的一致研判）与模式二（给定范围自主选股），
 * 并支持严格真实 LLM 模式（strictLLM=true）与本地零 Token 演示回退模式（strictLLM=false）。
 */
import {
  BaseProvider,
  AIRequest,
  AIResponse,
  UniverseAIRequest,
  UniverseAIResponse
} from './providers/BaseProvider';
import { ProviderFactory } from './ProviderFactory';
import { QuantFallbackEngine } from './QuantFallbackEngine';
import AIModel from '../../models/Model';
import logger from '../../utils/logger';

export interface AIModelConfig {
  provider: string;
  modelName: string;
}

export class AIService {
  private providers: Map<number, BaseProvider> = new Map();
  private modelConfigs: Map<number, AIModelConfig> = new Map();

  resolveModelConfig(model: AIModel): AIModelConfig {
    if (model.provider && model.modelName) {
      return { provider: model.provider, modelName: model.modelName };
    }
    const parts = (model.algorithm || '').split(':');
    if (parts.length >= 2) {
      return { provider: parts[0], modelName: parts.slice(1).join(':') };
    }
    return { provider: 'quant', modelName: 'balanced-factor' };
  }

  async initializeModel(
    modelId: number,
    config?: AIModelConfig,
    validateRemote: boolean = false
  ): Promise<boolean> {
    try {
      let resolvedConfig = config;
      if (!resolvedConfig) {
        const model = await AIModel.findByPk(modelId);
        if (!model) return false;
        resolvedConfig = this.resolveModelConfig(model);
      }

      this.modelConfigs.set(modelId, resolvedConfig);
      if (resolvedConfig.provider === 'quant') {
        this.providers.delete(modelId);
        return true;
      }

      const provider = ProviderFactory.createProvider(
        resolvedConfig.provider,
        resolvedConfig.modelName
      );
      if (!provider) {
        this.providers.delete(modelId);
        return false;
      }

      if (validateRemote) {
        const ok = await provider.validate();
        if (!ok) return false;
      }

      this.providers.set(modelId, provider);
      return true;
    } catch (error) {
      logger.error(`AI 服务初始化失败:`, error);
      return false;
    }
  }

  private async ensureProvider(model: AIModel): Promise<BaseProvider | null> {
    const cfg = this.resolveModelConfig(model);
    if (cfg.provider === 'quant') return null;
    // 每次按最新 env 动态检查是否就绪，支持热更新配置
    const provider = ProviderFactory.createProvider(cfg.provider, cfg.modelName);
    if (provider) {
      this.providers.set(model.id, provider);
    } else {
      this.providers.delete(model.id);
    }
    return provider;
  }

  /**
   * 模式一：单标的实时研判
   */
  async analyzeStock(
    modelId: number,
    request: AIRequest,
    options: { preferLLM?: boolean; strictLLM?: boolean; model?: AIModel } = {}
  ): Promise<AIResponse> {
    const preferLLM = options.preferLLM !== false;
    const strictLLM = options.strictLLM === true;
    const model = options.model || (await AIModel.findByPk(modelId));

    if (preferLLM && model) {
      const provider = await this.ensureProvider(model);
      if (provider) {
        const llmRes = await provider.analyze(request);
        if (llmRes.success) return llmRes;
        if (strictLLM) {
          return { ...llmRes, skipped: true };
        }
        logger.warn(`模型 ${model.name} LLM 调用失败，回退本地演示引擎: ${llmRes.reasoning}`);
      } else if (strictLLM) {
        return {
          success: false,
          skipped: true,
          action: 'hold',
          confidence: 0,
          reasoning: `提供商 ${model.provider || '未知'} 未启用或未配置 API Key（严格 LLM 模式下已跳过）`,
          stockCode: request.stockCode,
          stockName: request.stockName,
          source: 'llm'
        };
      }
    }

    return QuantFallbackEngine.analyze(request, modelId, model?.name);
  }

  /**
   * 模式二：给定候选范围由模型自主选股决策
   */
  async analyzeUniverse(
    modelId: number,
    request: UniverseAIRequest,
    options: { preferLLM?: boolean; strictLLM?: boolean; model?: AIModel } = {}
  ): Promise<UniverseAIResponse> {
    const preferLLM = options.preferLLM !== false;
    const strictLLM = options.strictLLM === true;
    const model = options.model || (await AIModel.findByPk(modelId));

    if (preferLLM && model) {
      const provider = await this.ensureProvider(model);
      if (provider) {
        const llmRes = await provider.analyzeUniverse(request);
        if (llmRes.success && llmRes.decisions.length > 0) return llmRes;
        if (strictLLM) {
          return { success: false, skipped: true, decisions: [], source: 'llm' };
        }
        logger.warn(`模型 ${model.name} 自主选股 LLM 调用失败，回退本地演示引擎`);
      } else if (strictLLM) {
        return { success: false, skipped: true, decisions: [], source: 'llm' };
      }
    }

    return QuantFallbackEngine.analyzeUniverse(request, modelId, model?.name);
  }

  getModelConfig(modelId: number) {
    return this.modelConfigs.get(modelId);
  }

  getProvider(modelId: number) {
    return this.providers.get(modelId);
  }
}

export default new AIService();
export { AIRequest, AIResponse, UniverseAIRequest, UniverseAIResponse };
