import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { AIModel, Account, Trade, Position, DecisionLog } from '../models';
import { getAllMarketIndices, getBenchmarkSeries } from '../services/dataSource';
import { getActiveStrategy } from '../services/strategyService';
import { getEnabledProviders } from '../config/aiProviders';
import {
  calculateDailyReturns,
  calculateMaxDrawdown,
  calculateSharpeRatio,
  calculateWinRate,
  calculateExcessReturn
} from '../services/tradeCalculator';
import { runArenaRound } from '../services/tradingEngine';
import marketMonitor from '../services/marketMonitor';
import logger from '../utils/logger';

function getStartDateByRange(range?: string): string | undefined {
  if (!range || range === 'all') return undefined;
  const d = new Date();
  if (range === '1w') d.setDate(d.getDate() - 10);
  else if (range === '1m') d.setDate(d.getDate() - 35);
  else if (range === '3m') d.setDate(d.getDate() - 100);
  else return undefined;
  return d.toISOString().split('T')[0];
}

/**
 * 构建「同股同策略 · 多模型决策对比矩阵」
 * 取最近一个有决策的交易日，将每只被研判的标的与各模型的动作/信心度/理由并排对齐，
 * 直接呈现相同策略下不同大模型的共识与分歧！
 */
function buildDecisionMatrix(
  decisions: DecisionLog[],
  models: AIModel[]
) {
  if (decisions.length === 0) {
    return { date: null as string | null, rows: [] as any[] };
  }

  const latestDate = String(decisions[0].date);
  const latestDecisions = decisions.filter((d) => String(d.date) === latestDate);

  // 按标的分组，保留每个模型对该标的的最新一条决策
  const byStock = new Map<
    string,
    {
      stockCode: string;
      stockName: string;
      selectionMode: string;
      byModel: Record<
        number,
        {
          action: 'buy' | 'sell' | 'hold';
          confidence: number;
          targetPrice: number | null;
          executed: boolean;
          executionNote: string;
          reasoning: string;
          source: 'llm' | 'quant_fallback';
        }
      >;
    }
  >();

  for (const d of latestDecisions) {
    if (!byStock.has(d.stockCode)) {
      byStock.set(d.stockCode, {
        stockCode: d.stockCode,
        stockName: d.stockName,
        selectionMode: d.selectionMode || 'fixed',
        byModel: {}
      });
    }
    const group = byStock.get(d.stockCode)!;
    if (!group.byModel[d.modelId]) {
      group.byModel[d.modelId] = {
        action: d.action,
        confidence: Number(d.confidence),
        targetPrice: d.targetPrice !== null && d.targetPrice !== undefined ? Number(d.targetPrice) : null,
        executed: d.executed,
        executionNote: d.executionNote || '',
        reasoning: d.reasoning,
        source: d.source
      };
    }
  }

  const rows = Array.from(byStock.values()).map((entry) => {
    const actions = Object.values(entry.byModel).map((v) => v.action);
    const buys = actions.filter((a) => a === 'buy').length;
    const sells = actions.filter((a) => a === 'sell').length;
    const holds = actions.filter((a) => a === 'hold').length;
    const uniqueActions = new Set(actions);

    let consensus = '观望一致';
    let divergent = false;
    if (uniqueActions.size >= 2) {
      divergent = true;
      consensus = buys > 0 && sells > 0 ? '多空激烈分歧' : '存在决策分歧';
    } else if (buys > 0) {
      consensus = '全员看多买入';
    } else if (sells > 0) {
      consensus = '全员看空卖出';
    }

    return {
      stockCode: entry.stockCode,
      stockName: entry.stockName,
      selectionMode: entry.selectionMode,
      buys,
      sells,
      holds,
      coveredModels: actions.length,
      totalModels: models.length,
      divergent,
      consensus,
      byModel: entry.byModel
    };
  });

  // 有分歧或买卖动作多的标的排在前面
  rows.sort((a, b) => Number(b.divergent) - Number(a.divergent) || b.buys + b.sells - (a.buys + a.sells));

  return { date: latestDate, rows };
}

class ArenaController {
  /**
   * 获取实盘竞技场总览（含全局统一策略 + 同股多模型决策对比矩阵 + 指数/曲线/成交/持仓）
   * GET /api/arena/overview?range=all|3m|1m|1w
   */
  async getOverview(req: Request, res: Response) {
    try {
      const range = String(req.query.range || 'all').toLowerCase();
      const startDate = getStartDateByRange(range);

      const [strategy, models] = await Promise.all([
        getActiveStrategy(),
        AIModel.findAll({ where: { isActive: true }, order: [['id', 'ASC']] })
      ]);

      const modelIds = models.map((m) => m.id);
      const modelMap = new Map(models.map((m) => [m.id, m]));
      const enabledLLMProviders = getEnabledProviders().filter((p) => p.requiresKey);

      const accountWhere: any = { modelId: { [Op.in]: modelIds } };
      if (startDate) accountWhere.date = { [Op.gte]: startDate };

      const [indices, accounts, allTrades, openPositions, recentDecisions, benchmarkRaw] =
        await Promise.all([
          getAllMarketIndices(),
          modelIds.length > 0
            ? Account.findAll({ where: accountWhere, order: [['date', 'ASC']] })
            : Promise.resolve([]),
          modelIds.length > 0
            ? Trade.findAll({
                where: { modelId: { [Op.in]: modelIds } },
                order: [
                  ['date', 'DESC'],
                  ['id', 'DESC']
                ],
                limit: 150
              })
            : Promise.resolve([]),
          modelIds.length > 0
            ? Position.findAll({
                where: { modelId: { [Op.in]: modelIds } },
                order: [['marketValue', 'DESC']]
              })
            : Promise.resolve([]),
          modelIds.length > 0
            ? DecisionLog.findAll({
                where: { modelId: { [Op.in]: modelIds } },
                order: [
                  ['date', 'DESC'],
                  ['id', 'DESC']
                ],
                limit: 140
              })
            : Promise.resolve([]),
          getBenchmarkSeries(startDate)
        ]);

      const accountsByModel = new Map<number, Account[]>();
      const allDateSet = new Set<string>();
      for (const acc of accounts) {
        const list = accountsByModel.get(acc.modelId) || [];
        list.push(acc);
        accountsByModel.set(acc.modelId, list);
        allDateSet.add(String(acc.date));
      }

      const benchmarkByDate = new Map<string, { nav: number; close: number }>();
      for (const b of benchmarkRaw) {
        benchmarkByDate.set(b.date, { nav: b.nav, close: b.close });
      }
      const sortedDates = Array.from(allDateSet).sort();
      const firstBenchClose =
        sortedDates.length > 0
          ? benchmarkByDate.get(sortedDates[0])?.close || benchmarkRaw[0]?.close || 1
          : 1;
      const lastBenchClose =
        sortedDates.length > 0
          ? benchmarkByDate.get(sortedDates[sortedDates.length - 1])?.close ||
            benchmarkRaw[benchmarkRaw.length - 1]?.close ||
            firstBenchClose
          : firstBenchClose;
      const benchmarkTotalReturn =
        firstBenchClose > 0
          ? parseFloat((((lastBenchClose - firstBenchClose) / firstBenchClose) * 100).toFixed(2))
          : 0;

      const tradesByModel = new Map<number, Trade[]>();
      for (const t of allTrades) {
        const list = tradesByModel.get(t.modelId) || [];
        list.push(t);
        tradesByModel.set(t.modelId, list);
      }

      const positionsByModel = new Map<number, Position[]>();
      for (const p of openPositions) {
        const list = positionsByModel.get(p.modelId) || [];
        list.push(p);
        positionsByModel.set(p.modelId, list);
      }

      const modelCards = models.map((m) => {
        const accs = accountsByModel.get(m.id) || [];
        const mTrades = tradesByModel.get(m.id) || [];
        const mPos = positionsByModel.get(m.id) || [];
        const initialCapital = strategy.initialCapital || Number(m.initialCapital) || 1000000;

        const navs = accs.map((a) => Number(a.nav));
        const baseNav = navs[0] || 1;
        const latestAcc = accs[accs.length - 1];
        const currentNav = latestAcc ? Number(latestAcc.nav) : 1;
        const totalAssets = latestAcc ? Number(latestAcc.totalAssets) : initialCapital;
        const cash = latestAcc ? Number(latestAcc.cash) : initialCapital;
        const positionsValue = latestAcc ? Number(latestAcc.positions) : 0;

        const periodReturnPct = baseNav > 0 ? ((currentNav - baseNav) / baseNav) * 100 : 0;
        const totalReturnPct = (currentNav - 1) * 100;
        const dailyReturns = calculateDailyReturns(navs);
        const sharpeRatio = calculateSharpeRatio(dailyReturns);
        const { maxDrawdown } = calculateMaxDrawdown(navs);
        const winRate = calculateWinRate(mTrades);

        return {
          id: m.id,
          name: m.name,
          algorithm: m.algorithm,
          provider: m.provider || 'quant',
          modelName: m.modelName || m.algorithm,
          riskProfile: strategy.riskProfile,
          color: m.color || '#2563eb',
          initialCapital,
          currentNav: parseFloat(currentNav.toFixed(4)),
          totalAssets: parseFloat(totalAssets.toFixed(2)),
          cash: parseFloat(cash.toFixed(2)),
          positionsValue: parseFloat(positionsValue.toFixed(2)),
          positionRatio:
            totalAssets > 0 ? parseFloat(((positionsValue / totalAssets) * 100).toFixed(1)) : 0,
          totalReturn: parseFloat(totalReturnPct.toFixed(2)),
          periodReturn: parseFloat(periodReturnPct.toFixed(2)),
          alpha: calculateExcessReturn(periodReturnPct, benchmarkTotalReturn),
          sharpeRatio: parseFloat(sharpeRatio.toFixed(2)),
          maxDrawdown: parseFloat(maxDrawdown.toFixed(2)),
          winRate: parseFloat(winRate.toFixed(1)),
          totalTrades: mTrades.length,
          openPositionsCount: mPos.length
        };
      });

      const firstNavByModel = new Map<number, number>();
      const accLookup = new Map<number, Map<string, Account>>();
      for (const m of models) {
        const list = accountsByModel.get(m.id) || [];
        firstNavByModel.set(m.id, list[0] ? Number(list[0].nav) : 1);
        accLookup.set(m.id, new Map(list.map((a) => [String(a.date), a])));
      }

      const chartSeries = sortedDates.map((date) => {
        const row: Record<string, any> = { date };
        const bench = benchmarkByDate.get(date);
        if (bench && firstBenchClose > 0) {
          const benchRelNav = bench.close / firstBenchClose;
          row.benchmarkAssets = parseFloat((strategy.initialCapital * benchRelNav).toFixed(2));
          row.benchmarkReturn = parseFloat(((benchRelNav - 1) * 100).toFixed(2));
        }

        for (const m of models) {
          const acc = accLookup.get(m.id)?.get(date);
          if (acc) {
            const baseNav = firstNavByModel.get(m.id) || 1;
            const nav = Number(acc.nav);
            const relRet = baseNav > 0 ? ((nav - baseNav) / baseNav) * 100 : 0;
            row[`m_${m.id}_assets`] = parseFloat(Number(acc.totalAssets).toFixed(2));
            row[`m_${m.id}_return`] = parseFloat(relRet.toFixed(2));
            row[`m_${m.id}_nav`] = parseFloat(nav.toFixed(4));
          }
        }
        return row;
      });

      const formattedTrades = allTrades.slice(0, 80).map((t) => {
        const m = modelMap.get(t.modelId);
        return {
          id: t.id,
          modelId: t.modelId,
          modelName: m?.name || `Model #${t.modelId}`,
          modelColor: m?.color || '#2563eb',
          stockCode: t.stockCode,
          stockName: t.stockName,
          action: t.action,
          price: Number(t.price),
          volume: Number(t.volume),
          amount: Number(t.amount),
          commission: Number(t.commission || 0),
          stampTax: Number(t.stampTax || 0),
          totalFee: Number(t.totalFee || 0),
          pnl: t.pnl !== null && t.pnl !== undefined ? Number(t.pnl) : null,
          pnlPercent:
            t.pnlPercent !== null && t.pnlPercent !== undefined ? Number(t.pnlPercent) : null,
          holdingDays: t.holdingDays || null,
          reason: t.reason || null,
          date: String(t.date),
          createdAt: t.createdAt
        };
      });

      const formattedDecisions = recentDecisions.map((d) => {
        const m = modelMap.get(d.modelId);
        return {
          id: d.id,
          modelId: d.modelId,
          modelName: m?.name || `Model #${d.modelId}`,
          modelColor: m?.color || '#2563eb',
          provider: m?.provider || 'quant',
          date: String(d.date),
          stockCode: d.stockCode,
          stockName: d.stockName,
          action: d.action,
          confidence: Number(d.confidence),
          reasoning: d.reasoning,
          targetPrice: d.targetPrice !== null && d.targetPrice !== undefined ? Number(d.targetPrice) : null,
          suggestedWeight:
            d.suggestedWeight !== null && d.suggestedWeight !== undefined
              ? Number(d.suggestedWeight)
              : null,
          executed: d.executed,
          executionNote: d.executionNote || '',
          source: d.source,
          selectionMode: d.selectionMode || 'fixed',
          strategyName: d.strategyName || strategy.name,
          latencyMs: d.latencyMs || null,
          createdAt: d.createdAt
        };
      });

      const formattedPositions = openPositions.map((p) => {
        const m = modelMap.get(p.modelId);
        return {
          id: p.id,
          modelId: p.modelId,
          modelName: m?.name || `Model #${p.modelId}`,
          modelColor: m?.color || '#2563eb',
          stockCode: p.stockCode,
          stockName: p.stockName,
          volume: Number(p.volume),
          availableVolume: Number(p.availableVolume),
          avgCost: Number(p.avgCost),
          currentPrice: Number(p.currentPrice),
          marketValue: Number(p.marketValue),
          unrealizedPnl: Number(p.unrealizedPnl),
          unrealizedPnlPercent: Number(p.unrealizedPnlPercent),
          buyDate: String(p.buyDate),
          lastTradeDate: String(p.lastTradeDate)
        };
      });

      const decisionMatrix = buildDecisionMatrix(recentDecisions, models);
      const sortedByReturn = [...modelCards].sort((a, b) => b.totalReturn - a.totalReturn);

      res.json({
        code: 0,
        data: {
          range,
          latestDate: sortedDates[sortedDates.length - 1] || null,
          strategy,
          providersReadyCount: enabledLLMProviders.length,
          indices,
          benchmark: {
            code: '000001.SH',
            name: '上证指数 Buy&Hold',
            totalReturn: benchmarkTotalReturn,
            finalAssets: parseFloat(
              (strategy.initialCapital * (1 + benchmarkTotalReturn / 100)).toFixed(2)
            )
          },
          highlights: {
            highest: sortedByReturn[0] || null,
            lowest: sortedByReturn[sortedByReturn.length - 1] || null
          },
          models: modelCards,
          chartSeries,
          decisionMatrix,
          trades: formattedTrades,
          decisions: formattedDecisions,
          positions: formattedPositions
        },
        message: 'success'
      });
    } catch (error) {
      logger.error('获取竞技场总览失败:', error);
      res.status(500).json({
        code: -1,
        message: '获取竞技场总览失败',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  /**
   * 触发一轮「同策略多模型实时交易」回合
   * POST /api/arena/run-round
   */
  async triggerRound(req: Request, res: Response) {
    try {
      const {
        modelIds,
        selectionMode,
        symbols,
        preferLLM = true,
        strictLLM = false,
        fetchRealtime = true
      } = req.body || {};

      const summary = await runArenaRound({
        modelIds: Array.isArray(modelIds) ? modelIds.map(Number) : undefined,
        selectionMode:
          selectionMode === 'fixed' || selectionMode === 'universe' ? selectionMode : undefined,
        symbols: Array.isArray(symbols) ? symbols.map(String) : undefined,
        preferLLM: Boolean(preferLLM),
        strictLLM: Boolean(strictLLM),
        fetchRealtime: Boolean(fetchRealtime)
      });

      const modeText = summary.selectionMode === 'fixed' ? '指定标的一致交易' : '给定范围自主选股';
      const sourceText =
        summary.llmDecisions > 0
          ? `真实LLM决策 ${summary.llmDecisions} 条`
          : `本地演示决策 ${summary.fallbackDecisions} 条`;

      marketMonitor.recordManualRoundCompleted(`手动触发「${modeText}」回合`);

      res.json({
        code: 0,
        data: summary,
        message: `完成 ${summary.date}「${modeText}」实时回合：${sourceText}，成交 ${summary.tradesExecuted} 笔${
          summary.skippedModels.length > 0
            ? `（${summary.skippedModels.length} 个未启用 Key 模型已跳过）`
            : ''
        }`
      });
    } catch (error) {
      logger.error('触发 AI 竞技回合失败:', error);
      res.status(500).json({
        code: -1,
        message: '执行竞技回合失败',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  async getPositions(req: Request, res: Response) {
    try {
      const { modelId } = req.query;
      const where: any = {};
      if (modelId) where.modelId = Number(modelId);

      const positions = await Position.findAll({
        where,
        include: [{ model: AIModel, as: 'model', attributes: ['id', 'name', 'color'] }],
        order: [['marketValue', 'DESC']]
      });

      const list = positions.map((p) => {
        const m = (p as any).model;
        return {
          id: p.id,
          modelId: p.modelId,
          modelName: m?.name || `Model #${p.modelId}`,
          modelColor: m?.color || '#2563eb',
          stockCode: p.stockCode,
          stockName: p.stockName,
          volume: Number(p.volume),
          availableVolume: Number(p.availableVolume),
          avgCost: Number(p.avgCost),
          currentPrice: Number(p.currentPrice),
          marketValue: Number(p.marketValue),
          unrealizedPnl: Number(p.unrealizedPnl),
          unrealizedPnlPercent: Number(p.unrealizedPnlPercent),
          buyDate: String(p.buyDate),
          lastTradeDate: String(p.lastTradeDate)
        };
      });

      res.json({ code: 0, data: list, message: 'success' });
    } catch (error) {
      logger.error('获取持仓列表失败:', error);
      res.status(500).json({ code: -1, message: '获取持仓列表失败' });
    }
  }

  async getDecisions(req: Request, res: Response) {
    try {
      const { modelId, action, executed, page = 1, pageSize = 30 } = req.query;
      const where: any = {};
      if (modelId) where.modelId = Number(modelId);
      if (action) where.action = String(action);
      if (executed !== undefined) where.executed = executed === 'true';

      const limit = Math.min(100, Math.max(1, Number(pageSize) || 30));
      const offset = (Math.max(1, Number(page) || 1) - 1) * limit;

      const { count, rows } = await DecisionLog.findAndCountAll({
        where,
        include: [{ model: AIModel, as: 'model', attributes: ['id', 'name', 'color', 'provider'] }],
        order: [
          ['date', 'DESC'],
          ['id', 'DESC']
        ],
        limit,
        offset
      });

      const list = rows.map((d) => {
        const m = (d as any).model;
        return {
          id: d.id,
          modelId: d.modelId,
          modelName: m?.name || `Model #${d.modelId}`,
          modelColor: m?.color || '#2563eb',
          provider: m?.provider || 'quant',
          date: String(d.date),
          stockCode: d.stockCode,
          stockName: d.stockName,
          action: d.action,
          confidence: Number(d.confidence),
          reasoning: d.reasoning,
          targetPrice: d.targetPrice !== null && d.targetPrice !== undefined ? Number(d.targetPrice) : null,
          suggestedWeight:
            d.suggestedWeight !== null && d.suggestedWeight !== undefined
              ? Number(d.suggestedWeight)
              : null,
          executed: d.executed,
          executionNote: d.executionNote || '',
          source: d.source,
          selectionMode: d.selectionMode || 'fixed',
          strategyName: d.strategyName || '',
          latencyMs: d.latencyMs || null,
          createdAt: d.createdAt
        };
      });

      res.json({
        code: 0,
        data: {
          list,
          total: count,
          page: Number(page),
          pageSize: limit,
          totalPages: Math.ceil(count / limit)
        },
        message: 'success'
      });
    } catch (error) {
      logger.error('获取 ModelChat 日志失败:', error);
      res.status(500).json({ code: -1, message: '获取决策日志失败' });
    }
  }
}

export default new ArenaController();
