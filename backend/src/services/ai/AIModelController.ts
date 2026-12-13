import AIService, { AIRequest, AIResponse } from './BaseAIService';
import AIModel from '../../models/Model';
import Market from '../../models/Market';
import Position from '../../models/Position';
import Account from '../../models/Account';
import { QuantFallbackEngine } from './QuantFallbackEngine';
import { A_SHARE_UNIVERSE, fetchRealtimeQuotesForCodes, isETFCode } from '../dataSource';
import { getActiveStrategy } from '../strategyService';
import logger from '../../utils/logger';

/**
 * AI 模型分析控制器（使用全局统一策略 + 实时最新行情进行单标的实时诊股）
 */
export class AIModelController {
  async initializeModel(modelId: number, provider?: string, modelName?: string): Promise<boolean> {
    try {
      const config = provider && modelName ? { provider, modelName } : undefined;
      return await AIService.initializeModel(modelId, config, true);
    } catch (error) {
      logger.error(`模型 ${modelId} 初始化失败:`, error);
      return false;
    }
  }

  async analyzeStock(
    modelId: number,
    stockCode: string,
    stockName?: string,
    currentPrice?: number,
    preferLLM: boolean = true,
    strictLLM: boolean = false
  ): Promise<AIResponse> {
    const [model, strategy] = await Promise.all([
      AIModel.findByPk(modelId),
      getActiveStrategy()
    ]);

    // 拉取实时价格（确保实时判断基于最新价）
    const realtimeMap = await fetchRealtimeQuotesForCodes([stockCode]);
    const liveQuote = realtimeMap.get(stockCode);
    const meta = A_SHARE_UNIVERSE.find((s) => s.code === stockCode);

    const bars = await Market.findAll({
      where: { stockCode },
      order: [['date', 'DESC']],
      limit: 25
    });
    const orderedBars = bars.reverse();
    const closes = orderedBars.map((b) => Number(b.close));
    const latestBar = orderedBars[orderedBars.length - 1];

    const resolvedPrice =
      liveQuote?.close ||
      (currentPrice && Number.isFinite(currentPrice) && currentPrice > 0
        ? currentPrice
        : latestBar
          ? Number(latestBar.close)
          : meta?.basePrice || 50);

    const resolvedName =
      liveQuote?.stockName || stockName || latestBar?.stockName || meta?.name || stockCode;

    if (closes.length === 0 || closes[closes.length - 1] !== resolvedPrice) {
      closes.push(resolvedPrice);
    }
    const indicators = QuantFallbackEngine.computeIndicators(closes);

    const [latestAccount, position] = await Promise.all([
      Account.findOne({ where: { modelId }, order: [['date', 'DESC']] }),
      Position.findOne({ where: { modelId, stockCode } })
    ]);

    const request: AIRequest = {
      stockCode,
      stockName: resolvedName,
      assetType: isETFCode(stockCode) ? 'etf' : 'stock',
      currentPrice: resolvedPrice,
      sector: meta?.sector,
      date: liveQuote?.date || (latestBar ? String(latestBar.date) : new Date().toISOString().split('T')[0]),
      riskProfile: strategy.riskProfile,
      systemPrompt: strategy.systemPrompt,
      strategyRules: {
        strategyName: strategy.name,
        maxSingleWeight: strategy.maxSingleWeight,
        maxPositions: strategy.maxPositions,
        cashBuffer: strategy.cashBuffer,
        stopLossPct: strategy.stopLossPct,
        takeProfitPct: strategy.takeProfitPct,
        stocksPerRound: strategy.stocksPerRound
      },
      indicators,
      portfolio: latestAccount
        ? {
            cash: Number(latestAccount.cash),
            totalAssets: Number(latestAccount.totalAssets),
            currentHoldingVolume: position ? Number(position.volume) : 0,
            availableVolume: position ? Number(position.availableVolume) : 0,
            avgCost: position ? Number(position.avgCost) : undefined,
            unrealizedPnlPercent: position ? Number(position.unrealizedPnlPercent) : undefined
          }
        : undefined
    };

    return await AIService.analyzeStock(modelId, request, {
      preferLLM,
      strictLLM,
      model: model || undefined
    });
  }
}

export default new AIModelController();
