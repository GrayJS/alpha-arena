import bcrypt from 'bcryptjs';
import { AIModel, User } from '../models';
import { getActiveStrategy } from '../services/strategyService';
import logger from '../utils/logger';

/**
 * 2026 年 12 月最新旗舰 LLM 参赛选手（全部共享全局统一的 ArenaStrategy 控制变量）
 */
export const DEFAULT_ARENA_MODELS = [
  {
    name: 'DeepSeek-V4-Pro',
    algorithm: 'siliconflow:deepseek-ai/DeepSeek-V4-Pro',
    provider: 'siliconflow',
    modelName: 'deepseek-ai/DeepSeek-V4-Pro',
    riskProfile: 'moderate',
    initialCapital: 1000000,
    color: '#2563eb',
    description: '硅基流动托管的 DeepSeek-V4-Pro 旗舰推理模型（同策略基准评测）',
    isActive: true
  },
  {
    name: 'DeepSeek-V4.1-Flash',
    algorithm: 'siliconflow:deepseek-ai/DeepSeek-V4.1-Flash',
    provider: 'siliconflow',
    modelName: 'deepseek-ai/DeepSeek-V4.1-Flash',
    riskProfile: 'moderate',
    initialCapital: 1000000,
    color: '#059669',
    description: '硅基流动托管的 DeepSeek-V4.1-Flash 高速多模态模型（同策略基准评测）',
    isActive: true
  },
  {
    name: '通义千问 Qwen4-Max',
    algorithm: 'dashscope:qwen4-max',
    provider: 'dashscope',
    modelName: 'qwen4-max',
    riskProfile: 'moderate',
    initialCapital: 1000000,
    color: '#7c3aed',
    description: '阿里云百炼最新旗舰 Qwen4-Max 模型（同策略基准评测）',
    isActive: true
  },
  {
    name: '通义千问 Qwen3.7-Plus',
    algorithm: 'dashscope:qwen3.7-plus',
    provider: 'dashscope',
    modelName: 'qwen3.7-plus',
    riskProfile: 'moderate',
    initialCapital: 1000000,
    color: '#0891b2',
    description: '阿里云百炼主力均衡 Qwen3.7-Plus 模型（同策略基准评测）',
    isActive: true
  },
  {
    name: 'Gemini 4 Neon',
    algorithm: 'gemini:gemini-4-neon',
    provider: 'gemini',
    modelName: 'gemini-4-neon',
    riskProfile: 'moderate',
    initialCapital: 1000000,
    color: '#ea580c',
    description: 'Google Gemini 4 Neon 前沿旗舰模型（同策略基准评测）',
    isActive: true
  }
];

export const seedData = async () => {
  try {
    logger.info('开始初始化种子数据...');

    const strategy = await getActiveStrategy();
    logger.info(`当前全局统一策略: ${strategy.name}`);

    const existingDemo = await User.findOne({ where: { email: 'demo@alpha-arena.cn' } });
    if (!existingDemo) {
      const passwordHash = await bcrypt.hash('demo123456', 10);
      await User.create({
        username: 'AlphaQuant',
        email: 'demo@alpha-arena.cn',
        passwordHash,
        role: 'admin'
      });
      logger.info('已创建默认演示账号: demo@alpha-arena.cn');
    }

    const existingCount = await AIModel.count();
    if (existingCount === 0) {
      const models = await AIModel.bulkCreate(
        DEFAULT_ARENA_MODELS.map((m) => ({
          ...m,
          riskProfile: strategy.riskProfile,
          initialCapital: strategy.initialCapital
        }))
      );
      logger.info(`已创建 ${models.length} 个参赛 AI 模型（全部共享统一策略）`);
    }

    logger.info('种子数据初始化完成！');
  } catch (error) {
    logger.error('种子数据初始化失败:', error);
    throw error;
  }
};
