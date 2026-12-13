/**
 * 真实历史 K 线拉取与同策略逐日建账工具
 * 1. 优先从腾讯公开行情拉取真实 90 个交易日的 A 股 + 场内 ETF + 上证指数日线 K 线；
 * 2. 仅在无外网环境下回退至确定性仿真 K 线；
 * 3. 严格按照当前生效的全局统一策略（模式一指定标的 / 模式二范围自选）在真实 K 线上逐日建账。
 */

import { Op } from 'sequelize';
import { AIModel, Account, Market, Position, DecisionLog, Trade } from '../models';
import {
  A_SHARE_UNIVERSE,
  BENCHMARK_CODE,
  BENCHMARK_NAME,
  isETFCode,
  syncMarketData
} from '../services/dataSource';
import { getActiveStrategy } from '../services/strategyService';
import {
  executeBuy,
  executeSell,
  markModelToMarket,
  unlockTPlusOnePositions
} from '../services/tradingEngine';
import type { UniverseCandidate } from '../services/ai/providers/BaseProvider';
import { QuantFallbackEngine } from '../services/ai/QuantFallbackEngine';
import logger from './logger';

function createSeededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getRecentTradingDates(count: number): string[] {
  const dates: string[] = [];
  const cursor = new Date();
  while (dates.length < count) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) dates.push(cursor.toISOString().split('T')[0]);
    cursor.setDate(cursor.getDate() - 1);
  }
  return dates.reverse();
}

/**
 * 确保数据库中存在近 90 日真实 A 股/ETF 历史行情（优先拉取腾讯真实日线）
 */
export async function ensureRealMarketHistory(
  stockCodes: string[],
  tradingDays: number = 90
): Promise<string[]> {
  // 1. 优先尝试在线拉取腾讯真实前复权日线 K 线
  try {
    await syncMarketData(stockCodes, tradingDays);
  } catch (err) {
    logger.warn('在线拉取真实历史行情失败，将检查本地库或回退仿真数据');
  }

  const benchRows = await Market.findAll({
    attributes: ['date'],
    where: { stockCode: BENCHMARK_CODE },
    order: [['date', 'ASC']]
  });

  if (benchRows.length >= 20) {
    const dates = benchRows.map((r) => String(r.date));
    return dates.slice(-tradingDays);
  }

  // 2. 离线兜底：生成确定性仿真行情
  const rand = createSeededRandom(20261214);
  const dates = getRecentTradingDates(tradingDays);
  const marketRows: any[] = [];
  const marketReturns = dates.map((_, idx) => {
    const wave = Math.sin((idx / tradingDays) * Math.PI * 3.2) * 0.004;
    const noise = (rand() - 0.49) * 0.015;
    return Math.max(-0.035, Math.min(0.035, wave + noise + 0.0003));
  });

  let idxClose = 3500;
  for (let i = 0; i < dates.length; i++) {
    const ret = marketReturns[i];
    const prev = idxClose;
    idxClose = parseFloat((prev * (1 + ret)).toFixed(2));
    marketRows.push({
      stockCode: BENCHMARK_CODE,
      stockName: BENCHMARK_NAME,
      open: prev,
      close: idxClose,
      high: parseFloat((Math.max(prev, idxClose) * 1.006).toFixed(2)),
      low: parseFloat((Math.min(prev, idxClose) * 0.994).toFixed(2)),
      volume: 300000000,
      amount: 420000000000,
      change: parseFloat((idxClose - prev).toFixed(2)),
      changePercent: parseFloat((ret * 100).toFixed(2)),
      date: dates[i]
    });
  }

  for (let sIdx = 0; sIdx < A_SHARE_UNIVERSE.length; sIdx++) {
    const stock = A_SHARE_UNIVERSE[sIdx];
    let price = stock.basePrice;
    const precision = stock.assetType === 'etf' ? 3 : 2;
    for (let i = 0; i < dates.length; i++) {
      const ret = Math.max(-0.095, Math.min(0.095, marketReturns[i] * 0.9 + (rand() - 0.495) * stock.volatility));
      const prev = price;
      price = parseFloat(Math.max(0.5, prev * (1 + ret)).toFixed(precision));
      marketRows.push({
        stockCode: stock.code,
        stockName: stock.name,
        open: prev,
        close: price,
        high: parseFloat((Math.max(prev, price) * 1.01).toFixed(precision)),
        low: parseFloat((Math.min(prev, price) * 0.99).toFixed(precision)),
        volume: 200000,
        amount: parseFloat((200000 * price).toFixed(2)),
        change: parseFloat((price - prev).toFixed(precision)),
        changePercent: parseFloat((ret * 100).toFixed(2)),
        date: dates[i]
      });
    }
  }

  await Market.bulkCreate(marketRows, { ignoreDuplicates: true });
  return dates;
}

/**
 * 基于真实历史 A 股/ETF K 线与当前全局统一策略，为尚未建账的活跃模型运行初始回放
 */
export async function generateAllMockData(tradingDays: number = 90) {
  try {
    const strategy = await getActiveStrategy();
    const models = await AIModel.findAll({
      where: { isActive: true },
      order: [['id', 'ASC']]
    });

    const modelsToSimulate: AIModel[] = [];
    for (const model of models) {
      const accountCount = await Account.count({ where: { modelId: model.id } });
      if (accountCount < 5) {
        await Account.destroy({ where: { modelId: model.id } });
        await Trade.destroy({ where: { modelId: model.id } });
        await Position.destroy({ where: { modelId: model.id } });
        await DecisionLog.destroy({ where: { modelId: model.id } });
        modelsToSimulate.push(model);
      }
    }

    if (modelsToSimulate.length === 0) {
      logger.info('所有活跃模型已有完整交易与净值记录，跳过初始回放（实时行情由盘中监听引擎自动同步）');
      return;
    }

    const allCodes = Array.from(
      new Set([
        ...A_SHARE_UNIVERSE.map((s) => s.code),
        ...strategy.fixedSymbols,
        ...strategy.stockPool
      ])
    );

    const dates = await ensureRealMarketHistory(allCodes, tradingDays);
    if (dates.length === 0) return;

    const activeTargets =
      strategy.selectionMode === 'fixed' ? strategy.fixedSymbols : strategy.stockPool;

    logger.info(
      `基于真实历史 K 线为 ${modelsToSimulate.length} 个模型运行 ${dates.length} 日同策略建账（模式: ${strategy.selectionMode}，标的数: ${activeTargets.length}）...`
    );

    const allMarketRows = await Market.findAll({
      where: {
        stockCode: { [Op.in]: allCodes },
        date: { [Op.gte]: dates[0], [Op.lte]: dates[dates.length - 1] }
      },
      order: [['date', 'ASC']]
    });

    const priceByDate = new Map<string, Map<string, number>>();
    const historyByStock = new Map<string, Array<{ date: string; close: number }>>();
    const stockNameMap = new Map<string, string>(A_SHARE_UNIVERSE.map((s) => [s.code, s.name]));
    const stockSectorMap = new Map<string, string>(A_SHARE_UNIVERSE.map((s) => [s.code, s.sector]));

    for (const row of allMarketRows) {
      const d = String(row.date);
      if (!priceByDate.has(d)) priceByDate.set(d, new Map());
      priceByDate.get(d)!.set(row.stockCode, Number(row.close));
      stockNameMap.set(row.stockCode, row.stockName);

      const arr = historyByStock.get(row.stockCode) || [];
      arr.push({ date: d, close: Number(row.close) });
      historyByStock.set(row.stockCode, arr);
    }

    const strategyRules = {
      strategyName: strategy.name,
      maxSingleWeight: strategy.maxSingleWeight,
      maxPositions: strategy.maxPositions,
      cashBuffer: strategy.cashBuffer,
      stopLossPct: strategy.stopLossPct,
      takeProfitPct: strategy.takeProfitPct,
      stocksPerRound: strategy.stocksPerRound
    };

    const cashByModel = new Map<number, number>();
    for (const m of modelsToSimulate) {
      cashByModel.set(m.id, strategy.initialCapital);
    }

    // 维护前一日价格（应对停牌日）
    const lastKnownPrices = new Map<string, number>();

    for (let dayIdx = 0; dayIdx < dates.length; dayIdx++) {
      const date = dates[dayIdx];
      const dayRaw = priceByDate.get(date) || new Map<string, number>();
      for (const [k, v] of dayRaw.entries()) lastKnownPrices.set(k, v);
      const dayPrices = new Map(lastKnownPrices);

      for (const m of modelsToSimulate) {
        await unlockTPlusOnePositions(date, m.id);
      }

      const isLastDay = dayIdx === dates.length - 1;
      const shouldDecideToday = dayIdx >= 5 && (isLastDay || dayIdx >= dates.length - 8 || dayIdx % 3 === 0);

      for (const model of modelsToSimulate) {
        let cash = cashByModel.get(model.id)!;

        if (shouldDecideToday) {
          const heldPositions = await Position.findAll({ where: { modelId: model.id } });
          const heldMap = new Map(heldPositions.map((p) => [p.stockCode, p]));
          let curPosVal = 0;
          for (const p of heldPositions) {
            curPosVal += Number(p.volume) * (dayPrices.get(p.stockCode) || Number(p.avgCost));
          }
          const curAssets = cash + curPosVal;

          if (strategy.selectionMode === 'fixed') {
            // 模式一：所有模型严格评估完全相同的 fixedSymbols
            for (const code of activeTargets) {
              const price = dayPrices.get(code);
              if (!price) continue;

              const hist = (historyByStock.get(code) || []).filter((h) => h.date <= date);
              const closes = hist.slice(-25).map((h) => h.close);
              const indicators = QuantFallbackEngine.computeIndicators(closes);
              const pos = heldMap.get(code);
              const avgCost = pos ? Number(pos.avgCost) : undefined;
              const upnlPct =
                pos && avgCost && avgCost > 0 ? ((price - avgCost) / avgCost) * 100 : undefined;

              const decisionRes = QuantFallbackEngine.analyze(
                {
                  stockCode: code,
                  stockName: stockNameMap.get(code) || code,
                  assetType: isETFCode(code) ? 'etf' : 'stock',
                  currentPrice: price,
                  sector: stockSectorMap.get(code),
                  date,
                  riskProfile: strategy.riskProfile,
                  systemPrompt: strategy.systemPrompt,
                  strategyRules,
                  indicators,
                  portfolio: {
                    cash,
                    totalAssets: curAssets,
                    currentHoldingVolume: pos ? Number(pos.volume) : 0,
                    availableVolume: pos ? Number(pos.availableVolume) : 0,
                    avgCost,
                    unrealizedPnlPercent: upnlPct
                  }
                },
                model.id,
                model.name
              );

              const shouldLog = decisionRes.action !== 'hold' || isLastDay || dayIdx >= dates.length - 5;
              let decisionRecord: DecisionLog | null = null;
              if (shouldLog) {
                decisionRecord = await DecisionLog.create({
                  modelId: model.id,
                  date,
                  stockCode: code,
                  stockName: stockNameMap.get(code) || code,
                  action: decisionRes.action,
                  confidence: decisionRes.confidence,
                  reasoning: decisionRes.reasoning,
                  targetPrice: decisionRes.expectedPrice,
                  suggestedWeight: decisionRes.suggestedWeight,
                  executed: false,
                  executionNote: decisionRes.action === 'hold' ? '观望' : '待撮合',
                  source: 'quant_fallback',
                  selectionMode: 'fixed',
                  strategyName: strategy.name,
                  latencyMs: 8
                });
              }

              if (decisionRes.action === 'buy') {
                const exec = await executeBuy({
                  model,
                  stockCode: code,
                  stockName: stockNameMap.get(code) || code,
                  price,
                  targetWeight: decisionRes.suggestedWeight,
                  date,
                  decisionLogId: decisionRecord?.id,
                  reason: decisionRes.reasoning,
                  cashOverride: cash,
                  strategy
                });
                if (exec.executed && exec.remainingCash !== undefined) {
                  cash = exec.remainingCash;
                  const ref = await Position.findOne({ where: { modelId: model.id, stockCode: code } });
                  if (ref) heldMap.set(code, ref);
                }
                if (decisionRecord) await decisionRecord.update({ executed: exec.executed, executionNote: exec.note });
              } else if (decisionRes.action === 'sell') {
                const exec = await executeSell({
                  model,
                  stockCode: code,
                  price,
                  sellRatio: 1,
                  date,
                  decisionLogId: decisionRecord?.id,
                  reason: decisionRes.reasoning,
                  cashOverride: cash,
                  strategy
                });
                if (exec.executed && exec.remainingCash !== undefined) {
                  cash = exec.remainingCash;
                  heldMap.delete(code);
                }
                if (decisionRecord) await decisionRecord.update({ executed: exec.executed, executionNote: exec.note });
              }
            }
          } else {
            // 模式二：在给定候选范围内由每个模型自主筛选并交易
            const candidateCodes = Array.from(new Set([...activeTargets, ...Array.from(heldMap.keys())]));
            const candidates: UniverseCandidate[] = [];
            for (const code of candidateCodes) {
              const price = dayPrices.get(code);
              if (!price) continue;
              const hist = (historyByStock.get(code) || []).filter((h) => h.date <= date);
              const closes = hist.slice(-25).map((h) => h.close);
              const indicators = QuantFallbackEngine.computeIndicators(closes);
              const pos = heldMap.get(code);
              const avgCost = pos ? Number(pos.avgCost) : undefined;
              const upnlPct =
                pos && avgCost && avgCost > 0 ? ((price - avgCost) / avgCost) * 100 : undefined;

              candidates.push({
                stockCode: code,
                stockName: stockNameMap.get(code) || code,
                assetType: isETFCode(code) ? 'etf' : 'stock',
                sector: stockSectorMap.get(code),
                currentPrice: price,
                indicators,
                holdingVolume: pos ? Number(pos.volume) : 0,
                availableVolume: pos ? Number(pos.availableVolume) : 0,
                avgCost,
                unrealizedPnlPercent: upnlPct
              });
            }

            const uniRes = QuantFallbackEngine.analyzeUniverse(
              {
                date,
                scopeLabel: strategy.universeScopeLabel,
                riskProfile: strategy.riskProfile,
                systemPrompt: strategy.systemPrompt,
                strategyRules,
                cash,
                totalAssets: curAssets,
                currentPositionsCount: heldPositions.length,
                candidates
              },
              model.id,
              model.name
            );

            for (const decisionRes of uniRes.decisions) {
              const price = dayPrices.get(decisionRes.stockCode);
              if (!price) continue;
              const shouldLog = decisionRes.action !== 'hold' || isLastDay || dayIdx >= dates.length - 5;
              let decisionRecord: DecisionLog | null = null;
              if (shouldLog) {
                decisionRecord = await DecisionLog.create({
                  modelId: model.id,
                  date,
                  stockCode: decisionRes.stockCode,
                  stockName: decisionRes.stockName,
                  action: decisionRes.action,
                  confidence: decisionRes.confidence,
                  reasoning: decisionRes.reasoning,
                  targetPrice: decisionRes.expectedPrice,
                  suggestedWeight: decisionRes.suggestedWeight,
                  executed: false,
                  executionNote: decisionRes.action === 'hold' ? '自主观察' : '待撮合',
                  source: 'quant_fallback',
                  selectionMode: 'universe',
                  strategyName: strategy.name,
                  latencyMs: 10
                });
              }

              if (decisionRes.action === 'sell') {
                const exec = await executeSell({
                  model,
                  stockCode: decisionRes.stockCode,
                  price,
                  sellRatio: 1,
                  date,
                  decisionLogId: decisionRecord?.id,
                  reason: decisionRes.reasoning,
                  cashOverride: cash,
                  strategy
                });
                if (exec.executed && exec.remainingCash !== undefined) {
                  cash = exec.remainingCash;
                  heldMap.delete(decisionRes.stockCode);
                }
                if (decisionRecord) await decisionRecord.update({ executed: exec.executed, executionNote: exec.note });
              } else if (decisionRes.action === 'buy') {
                const exec = await executeBuy({
                  model,
                  stockCode: decisionRes.stockCode,
                  stockName: decisionRes.stockName,
                  price,
                  targetWeight: decisionRes.suggestedWeight,
                  date,
                  decisionLogId: decisionRecord?.id,
                  reason: decisionRes.reasoning,
                  cashOverride: cash,
                  strategy
                });
                if (exec.executed && exec.remainingCash !== undefined) {
                  cash = exec.remainingCash;
                  const ref = await Position.findOne({
                    where: { modelId: model.id, stockCode: decisionRes.stockCode }
                  });
                  if (ref) heldMap.set(decisionRes.stockCode, ref);
                }
                if (decisionRecord) await decisionRecord.update({ executed: exec.executed, executionNote: exec.note });
              }
            }
          }
        }

        cashByModel.set(model.id, cash);
        await markModelToMarket(model, date, dayPrices, cash, strategy);
      }
    }

    logger.info('真实历史 K 线同策略回放建账完成');
  } catch (error) {
    logger.error('初始建账失败:', error);
    throw error;
  }
}
