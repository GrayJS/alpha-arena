import { Router, Request, Response } from 'express';
import { AIModel, Account, Trade, Position, DecisionLog, Market } from '../models';
import {
  getActiveStrategy,
  updateActiveStrategy,
  STRATEGY_PRESETS
} from '../services/strategyService';
import {
  A_SHARE_UNIVERSE,
  UNIVERSE_SCOPE_PRESETS,
  lookupAndSyncSymbol,
  syncMarketData,
  getLatestStockQuotes
} from '../services/dataSource';
import { generateAllMockData } from '../utils/mockData';
import marketMonitor from '../services/marketMonitor';
import logger from '../utils/logger';

const router = Router();

/**
 * 获取当前全局统一竞技策略、预设策略模板、候选范围模板及可选股票/ETF清单
 * GET /api/strategy
 */
router.get('/', async (_req: Request, res: Response) => {
  try {
    const strategy = await getActiveStrategy();
    const allCodes = Array.from(
      new Set([
        ...A_SHARE_UNIVERSE.map((s) => s.code),
        ...strategy.fixedSymbols,
        ...strategy.stockPool
      ])
    );
    const quotes = await getLatestStockQuotes(allCodes);
    const quoteMap = new Map(quotes.map((q) => [q.stockCode, q]));

    const catalog = allCodes.map((code) => {
      const meta = A_SHARE_UNIVERSE.find((s) => s.code === code);
      const q = quoteMap.get(code);
      return {
        code,
        name: q?.stockName || meta?.name || code,
        assetType: q?.assetType || meta?.assetType || 'stock',
        sector: meta?.sector || (q?.assetType === 'etf' ? '自定义ETF' : '自定义个股'),
        price: q?.close ?? meta?.basePrice ?? null,
        changePercent: q?.changePercent ?? null,
        date: q?.date ?? null
      };
    });

    res.json({
      code: 0,
      data: {
        strategy,
        presets: STRATEGY_PRESETS,
        scopePresets: UNIVERSE_SCOPE_PRESETS,
        catalog
      },
      message: 'success'
    });
  } catch (error) {
    logger.error('获取统一策略配置失败:', error);
    res.status(500).json({ code: -1, message: '获取统一策略配置失败' });
  }
});

/**
 * 更新全局统一策略（支持切换模式一/模式二、修改指定标的/候选范围、编辑共享 Prompt 与风控参数）
 * PUT /api/strategy
 */
router.put('/', async (req: Request, res: Response) => {
  try {
    const updated = await updateActiveStrategy(req.body || {});

    // 同步统一风控档位到全部活跃模型以保持严格控制变量
    await AIModel.update(
      {
        riskProfile: updated.riskProfile,
        initialCapital: updated.initialCapital
      },
      { where: {} }
    );

    // 若新增了未知股票/ETF代码，后台补齐真实历史 K 线
    const targetCodes = Array.from(new Set([...updated.fixedSymbols, ...updated.stockPool]));
    const existingQuotes = await getLatestStockQuotes(targetCodes);
    const existingSet = new Set(existingQuotes.map((q) => q.stockCode));
    const missing = targetCodes.filter((c) => !existingSet.has(c));
    if (missing.length > 0) {
      await syncMarketData(missing, 90);
    }

    // 热重载盘中监听与触发频率配置（立即生效，无需重启后端）
    await marketMonitor.reloadConfig();

    res.json({
      code: 0,
      data: updated,
      message: '全局统一策略与监听频率已更新并即时生效'
    });
  } catch (error) {
    logger.error('更新统一策略配置失败:', error);
    res.status(500).json({
      code: -1,
      message: error instanceof Error ? error.message : '更新策略失败'
    });
  }
});

/**
 * 实时查询任意 6 位 A 股或场内 ETF 代码并同步 90 日真实历史 K 线
 * POST /api/strategy/lookup-symbol
 */
router.post('/lookup-symbol', async (req: Request, res: Response) => {
  try {
    const { code } = req.body || {};
    if (!code) {
      return res.status(400).json({ code: -1, message: '请输入 6 位股票或场内 ETF 代码' });
    }
    const info = await lookupAndSyncSymbol(String(code));
    res.json({
      code: 0,
      data: info,
      message: `已获取 ${info.name}(${info.code}) 实时行情并同步 ${info.syncedBars} 日真实 K 线`
    });
  } catch (error) {
    res.status(400).json({
      code: -1,
      message: error instanceof Error ? error.message : '查询标的代码失败'
    });
  }
});

/**
 * 按当前统一策略重置竞技场账本
 * POST /api/strategy/reset-arena
 * body.mode: 'clean'（清空至 Day 0 净值 1.0，准备纯真实 LLM 实盘开赛）| 'demo_replay'（用真实历史 K 线重跑 90 日演示）
 */
router.post('/reset-arena', async (req: Request, res: Response) => {
  try {
    const mode = req.body?.mode === 'clean' ? 'clean' : 'demo_replay';
    const strategy = await getActiveStrategy();

    await Trade.destroy({ where: {} });
    await DecisionLog.destroy({ where: {} });
    await Position.destroy({ where: {} });
    await Account.destroy({ where: {} });

    const models = await AIModel.findAll({ order: [['id', 'ASC']] });
    for (const m of models) {
      await m.update({
        initialCapital: strategy.initialCapital,
        riskProfile: strategy.riskProfile
      });
    }

    if (mode === 'clean') {
      const latestBar = await Market.findOne({ order: [['date', 'DESC']] });
      const startDate = latestBar ? String(latestBar.date) : new Date().toISOString().split('T')[0];

      await Account.bulkCreate(
        models.map((m) => ({
          modelId: m.id,
          nav: 1.0,
          navChange: 0,
          navChangePercent: 0,
          totalAssets: strategy.initialCapital,
          cash: strategy.initialCapital,
          positions: 0,
          date: startDate
        }))
      );

      return res.json({
        code: 0,
        data: { mode: 'clean', startDate, modelsCount: models.length },
        message: `竞技场已清零至 Day 0（全员初始资金 ¥${strategy.initialCapital.toLocaleString()}），可立即开启纯真实大模型同策略实盘！`
      });
    }

    // 使用当前生效的统一策略（含所选 fixed/universe 模式与标的）基于真实历史 K 线重新回放 90 日
    await generateAllMockData(90);
    return res.json({
      code: 0,
      data: { mode: 'demo_replay', selectionMode: strategy.selectionMode, strategyName: strategy.name },
      message: `已基于真实 A 股/ETF 历史 K 线按当前策略（${
        strategy.selectionMode === 'fixed' ? '模式一：指定标的' : '模式二：范围自选'
      }）重新建账完成`
    });
  } catch (error) {
    logger.error('重置竞技场失败:', error);
    res.status(500).json({ code: -1, message: '重置竞技场失败' });
  }
});

export default router;
