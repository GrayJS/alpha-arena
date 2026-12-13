import { ProviderConfig } from './BaseProvider';
import { OpenAICompatibleProvider } from './OpenAICompatibleProvider';

/**
 * 硅基流动提供商（OpenAI 兼容接口）
 */
export class SiliconFlowProvider extends OpenAICompatibleProvider {
  constructor(config: ProviderConfig, modelName: string = 'deepseek-ai/DeepSeek-V3') {
    super(config, modelName, '硅基流动');
  }
}
