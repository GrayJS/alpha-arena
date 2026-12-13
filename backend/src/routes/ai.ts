import { Router, Request, Response } from 'express';
import AIModelController from '../services/ai/AIModelController';
import AIModel from '../models/Model';
import { ProviderFactory } from '../services/ai/ProviderFactory';
import { getAvailableModels } from '../config/aiProviders';
import logger from '../utils/logger';

const router = Router();

/**
 * 初始化/测试单个模型的 AI 服务连通性
 * POST /api/ai/init
 */
router.post('/init', async (req: Request, res: Response) => {
  try {
    const { modelId, provider, modelName } = req.body || {};
    if (!modelId) {
      return res.status(400).json({ code: -1, message: '缺少必要参数：modelId' });
    }

    const model = await AIModel.findByPk(modelId);
    if (!model) {
      return res.status(404).json({ code: -1, message: '模型不存在' });
    }

    const success = await AIModelController.initializeModel(Number(modelId), provider, modelName);
    res.json({
      code: success ? 0 : -1,
      message: success ? 'AI 服务连通性验证通过' : '远端 AI 服务未启用或校验未通过（运行时将自动使用内置量化引擎）',
      data: { modelId: Number(modelId), connected: success }
    });
  } catch (error) {
    logger.error('AI 服务初始化失败:', error);
    res.status(500).json({ code: -1, message: 'AI 服务初始化失败' });
  }
});

/**
 * 实时 AI 诊股分析（自动补充历史行情指标与当前持仓上下文）
 * POST /api/ai/analyze
 */
router.post('/analyze', async (req: Request, res: Response) => {
  try {
    const { modelId, stockCode, stockName, currentPrice, preferLLM = true } = req.body || {};
    if (!modelId || !stockCode) {
      return res.status(400).json({ code: -1, message: '缺少必要参数：modelId 和 stockCode' });
    }

    const result = await AIModelController.analyzeStock(
      Number(modelId),
      String(stockCode).trim(),
      stockName ? String(stockName).trim() : undefined,
      currentPrice ? parseFloat(String(currentPrice)) : undefined,
      Boolean(preferLLM)
    );

    res.json({ code: 0, data: result, message: 'success' });
  } catch (error) {
    logger.error('股票分析失败:', error);
    res.status(500).json({
      code: -1,
      message: '股票分析失败',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * 获取可用模型清单（含提供商配置状态）
 * GET /api/ai/models
 */
router.get('/models', async (_req: Request, res: Response) => {
  try {
    res.json({ code: 0, data: getAvailableModels(), message: 'success' });
  } catch (error) {
    logger.error('获取 AI 模型列表失败:', error);
    res.status(500).json({ code: -1, message: '获取 AI 模型列表失败' });
  }
});

/**
 * 获取所有提供商及其配置健康状态（不暴露 API Key）
 * GET /api/ai/providers
 */
router.get('/providers', async (_req: Request, res: Response) => {
  try {
    const providers = ProviderFactory.getAvailableProviders();
    res.json({
      code: 0,
      data: providers.map((p) => ({
        name: p.name,
        displayName: p.displayName,
        baseUrl: p.baseUrl,
        models: p.models,
        enabled: p.enabled,
        configured: p.configured,
        requiresKey: p.requiresKey,
        ready: p.enabled && p.configured
      })),
      message: 'success'
    });
  } catch (error) {
    logger.error('获取提供商列表失败:', error);
    res.status(500).json({ code: -1, message: '获取提供商列表失败' });
  }
});

export default router;
