import { ProviderConfig } from './BaseProvider';
import { OpenAICompatibleProvider } from './OpenAICompatibleProvider';

/**
 * 阿里云百炼模型服务提供商（兼容模式 OpenAI 协议）
 * 对应 DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
 */
export class DashScopeProvider extends OpenAICompatibleProvider {
  constructor(config: ProviderConfig, modelName: string = 'qwen-plus') {
    super(config, modelName, '阿里云百炼');
  }
}
