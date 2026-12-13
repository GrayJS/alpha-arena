import {
  BaseProvider,
  AIRequest,
  AIResponse,
  UniverseAIRequest,
  UniverseAIResponse,
  ProviderConfig
} from './BaseProvider';
import logger from '../../../utils/logger';

/**
 * 通用 OpenAI Chat Completions 兼容协议提供商
 * 支持模式一（单标的一致研判）与模式二（给定范围自主选股）
 */
export class OpenAICompatibleProvider extends BaseProvider {
  protected providerLabel: string;

  constructor(
    config: ProviderConfig,
    modelName: string,
    providerLabel: string = 'OpenAI-Compatible'
  ) {
    super(config, modelName);
    this.providerLabel = providerLabel;
  }

  async analyze(request: AIRequest): Promise<AIResponse> {
    const startedAt = Date.now();
    try {
      const base = this.config.baseUrl.replace(/\/+$/, '');
      const url = `${base}/chat/completions`;

      const response = await this.fetchWithTimeout(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`
        },
        body: JSON.stringify({
          model: this.modelName,
          messages: [
            { role: 'system', content: this.buildSystemPrompt(request) },
            { role: 'user', content: this.buildPrompt(request) }
          ],
          temperature: 0.35,
          max_tokens: 600
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`${this.providerLabel} API 失败 (${response.status}): ${errorText.slice(0, 200)}`);
      }

      const data: any = await response.json();
      const message = data.choices?.[0]?.message;
      const aiContent = message?.content || message?.reasoning_content || '';

      const result = this.parseResponse(aiContent, request);
      result.latencyMs = Date.now() - startedAt;
      result.rawResponse = data;
      return result;
    } catch (error) {
      logger.warn(`${this.providerLabel}(${this.modelName}) 单标的分析失败:`, error);
      return {
        success: false,
        action: 'hold',
        confidence: 0,
        reasoning: `${this.providerLabel} 调用失败: ${error instanceof Error ? error.message : 'Unknown error'}`,
        stockCode: request.stockCode,
        stockName: request.stockName,
        source: 'llm',
        latencyMs: Date.now() - startedAt
      };
    }
  }

  async analyzeUniverse(request: UniverseAIRequest): Promise<UniverseAIResponse> {
    const startedAt = Date.now();
    try {
      const base = this.config.baseUrl.replace(/\/+$/, '');
      const url = `${base}/chat/completions`;

      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiKey}`
          },
          body: JSON.stringify({
            model: this.modelName,
            messages: [
              { role: 'system', content: this.buildUniverseSystemPrompt(request) },
              { role: 'user', content: this.buildUniverseUserPrompt(request) }
            ],
            temperature: 0.35,
            max_tokens: 1200
          })
        },
        35000
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`${this.providerLabel} 选股 API 失败 (${response.status}): ${errorText.slice(0, 200)}`);
      }

      const data: any = await response.json();
      const message = data.choices?.[0]?.message;
      const aiContent = message?.content || message?.reasoning_content || '';

      const parsed = this.parseUniverseResponse(aiContent, request);
      parsed.latencyMs = Date.now() - startedAt;
      parsed.rawResponse = data;
      return parsed;
    } catch (error) {
      logger.warn(`${this.providerLabel}(${this.modelName}) 范围自选分析失败:`, error);
      return {
        success: false,
        decisions: [],
        source: 'llm',
        latencyMs: Date.now() - startedAt
      };
    }
  }

  async validate(): Promise<boolean> {
    try {
      const base = this.config.baseUrl.replace(/\/+$/, '');
      const url = `${base}/chat/completions`;
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiKey}`
          },
          body: JSON.stringify({
            model: this.modelName,
            messages: [{ role: 'user', content: 'ping' }],
            max_tokens: 8
          })
        },
        12000
      );
      return response.ok;
    } catch {
      return false;
    }
  }
}
