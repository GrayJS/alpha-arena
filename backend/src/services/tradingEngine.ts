/**
 * A 股 & 场内 ETF 实时仿真撮合引擎（Controlled Same-Strategy Benchmark Engine）
 * - 所有参赛大模型严格共享同一份 ArenaStrategy（统一 System Prompt、统一初始资金、统一仓位与持股上限）
 * - 模式一（fixed）：所有模型针对用户指定的完全相同的股票/ETF列表逐一实时研判并交易
 * - 模式二（universe）：给定股票/ETF候选范围，所有模型扫描同一份实时行情快照并自主挑选标的交易
 * - 实时拉取腾讯公开行情最新价；严格遵循 T+1、100 股整数手、A股万5印花税（ETF免印花税）
 */

import { Op } from 'sequelize';
import { AIModel, Account, Trade, Position, DecisionLog, Market } from '../models';
import type { SelectionMode } from '../models/ArenaStrategy';
import { calculateAShareFees } from './tradeCalculator';
import {
  A_SHARE_UNIVERSE,
  fetchRealtimeQuotesForCodes,
  getLatestStockQuotes,
  isETFCode,
  syncMarketData
} from './dataSource';
import { getActiveStrategy, type UnifiedStrategyDTO } from './strategyService';
import AIService from './ai/BaseAIService';
import type { UniverseCandidate } from './ai/providers/BaseProvider';
import { QuantFallbackEngine } from './ai/QuantFallbackEngine';
import logger from '../utils/logger';

export interface ExecutionResult {
  executed: boolean;
  trade?: Trade;
  note: string;
}

export interface ArenaRoundOptions {
  date?: string;
  modelIds?: number[];
  selectionMode?: SelectionMode;
  symbols?: string[];
  preferLLM?: boolean;
  strictLLM?: boolean;
  fetchRealtime?: boolean;
}

export interface ArenaRoundSummary {
  date: string;
  selectionMode: SelectionMode;
  strategyName: string;
  evaluatedSymbols: string[];
  modelsProcessed: number;
  decisionsCreated: number;
  llmDecisions: number;
  fallbackDecisions: number;
  skippedModels: string[];
  tradesExecuted: number;
  results: Array<{
    modelId: number;
    modelName: string;
    decisions: number;
    trades: number;
    nav: number;
    totalAssets: number;
    skipped?: boolean;
  }>;
}

export function getRiskLimits(riskProfile: string, strategy?: UnifiedStrategyDTO) {
  if (strategy) {
    return {
      maxSingleWeight: strategy.maxSingleWeight,
      maxPositions: strategy.maxPositions,
      cashBuffer: strategy.cashBuffer
    };
  }
  switch (riskProfile) {
    case 'conservative':
      return { maxSingleWeight: 0.25, maxPositions: 5, cashBuffer: 0.2 };
    case 'aggressive':
      return { maxSingleWeight: 0.4, maxPositions: 4, cashBuffer: 0.05 };
    default:
      return { maxSingleWeight: 0.3, maxPositions: 5, cashBuffer: 0.1 };
  }
}

async function getModelCashAndAssets(model: AIModel, strategy?: UnifiedStrategyDTO) {
  const latestAccount = await Account.findOne({
    where: { modelId: model.id },
    order: [['date', 'DESC']]
  });
  const initialCapital = strategy?.initialCapital || Number(model.initialCapital) || 1000000;
  if (!latestAccount) {
    return {
      cash: initialCapital,
      totalAssets: initialCapital,
      nav: 1.0,
      lastDate: null as string | null
    };
  }
  return {
    cash: Number(latestAccount.cash),
    totalAssets: Number(latestAccount.totalAssets),
    nav: Number(latestAccount.nav),
    lastDate: String(latestAccount.date)
  };
}

export async function unlockTPlusOnePositions(currentDate: string, modelId?: number): Promise<void> {
  const where: any = { lastTradeDate: { [Op.lt]: currentDate } };
  if (modelId !== undefined) where.modelId = modelId;

  const positions = await Position.findAll({ where });
  for (const pos of positions) {
    if (pos.availableVolume < pos.volume) {
      pos.availableVolume = pos.volume;
      await pos.save();
    }
  }
}

/**
 * 执行模拟买入（100 股整数手 + 统一风控上限 + 真实佣金/过户费 + T+1 冻结当日股数）
 */
export async function executeBuy(params: {
  model: AIModel;
  stockCode: string;
  stockName: string;
  price: number;
  targetWeight?: number;
  date: string;
  decisionLogId?: number;
  reason?: string;
  cashOverride?: number;
  strategy?: UnifiedStrategyDTO;
}): Promise<ExecutionResult & { remainingCash?: number }> {
  const { model, stockCode, stockName, price, date, decisionLogId, reason, strategy } = params;

  if (!Number.isFinite(price) || price <= 0) {
    return { executed: false, note: '行情价格无效，跳过买入' };
  }

  const limits = getRiskLimits(strategy?.riskProfile || model.riskProfile, strategy);
  const currentPositions = await Position.findAll({ where: { modelId: model.id } });
  const existingPos = currentPositions.find((p) => p.stockCode === stockCode);

  if (!existingPos && currentPositions.length >= limits.maxPositions) {
    return { executed: false, note: `已达统一策略最大持股上限（${limits.maxPositions} 只）` };
  }

  const state = await getModelCashAndAssets(model, strategy);
  const cash = params.cashOverride !== undefined ? params.cashOverride : state.cash;
  const holdingsValue = currentPositions.reduce(
    (sum, p) => sum + Number(p.volume) * Number(p.currentPrice || p.avgCost),
    0
  );
  const totalAssets = cash + holdingsValue;

  const weight = Math.min(limits.maxSingleWeight, Math.max(0.08, params.targetWeight || 0.22));
  const existingValue = existingPos ? Number(existingPos.volume) * price : 0;
  const maxTargetValue = totalAssets * limits.maxSingleWeight;
  const desiredBuyValue = Math.min(totalAssets * weight, Math.max(0, maxTargetValue - existingValue));

  const spendableCash = Math.max(0, cash - totalAssets * limits.cashBuffer);
  const budget = Math.min(desiredBuyValue, spendableCash);

  const rawLots = Math.floor(budget / (price * 100));
  if (rawLots < 1) {
    return { executed: false, note: '可用资金不足 1 手（100 股/份）或已达单标的仓位上限' };
  }

  const isETF = isETFCode(stockCode);
  let volume = rawLots * 100;
  let amount = parseFloat((volume * price).toFixed(2));
  let fees = calculateAShareFees('buy', amount, isETF);

  while (volume >= 100 && amount + fees.totalFee > cash) {
    volume -= 100;
    amount = parseFloat((volume * price).toFixed(2));
    fees = calculateAShareFees('buy', amount, isETF);
  }

  if (volume < 100) {
    return { executed: false, note: '计提手续费后可用资金不足 1 手' };
  }

  const remainingCash = parseFloat((cash - amount - fees.totalFee).toFixed(2));
  const precision = isETF ? 3 : 2;

  if (existingPos) {
    const prevVol = Number(existingPos.volume);
    const prevCost = Number(existingPos.avgCost);
    const newVol = prevVol + volume;
    const newAvgCost = (prevVol * prevCost + amount + fees.totalFee) / newVol;
    const marketValue = newVol * price;
    const unrealizedPnl = (price - newAvgCost) * newVol;
    const unrealizedPnlPercent = newAvgCost > 0 ? ((price - newAvgCost) / newAvgCost) * 100 : 0;

    await existingPos.update({
      volume: newVol,
      avgCost: parseFloat(newAvgCost.toFixed(4)),
      currentPrice: price,
      marketValue: parseFloat(marketValue.toFixed(2)),
      unrealizedPnl: parseFloat(unrealizedPnl.toFixed(2)),
      unrealizedPnlPercent: parseFloat(unrealizedPnlPercent.toFixed(4)),
      lastTradeDate: date
    });
  } else {
    const unitCostWithFee = (amount + fees.totalFee) / volume;
    const marketValue = volume * price;
    const unrealizedPnl = marketValue - (amount + fees.totalFee);
    const unrealizedPnlPercent =
      unitCostWithFee > 0 ? ((price - unitCostWithFee) / unitCostWithFee) * 100 : 0;

    await Position.create({
      modelId: model.id,
      stockCode,
      stockName,
      volume,
      availableVolume: 0,
      avgCost: parseFloat(unitCostWithFee.toFixed(4)),
      currentPrice: price,
      marketValue: parseFloat(marketValue.toFixed(2)),
      unrealizedPnl: parseFloat(unrealizedPnl.toFixed(2)),
      unrealizedPnlPercent: parseFloat(unrealizedPnlPercent.toFixed(4)),
      buyDate: date,
      lastTradeDate: date
    });
  }

  const trade = await Trade.create({
    modelId: model.id,
    stockCode,
    stockName,
    action: 'buy',
    price: parseFloat(price.toFixed(precision)),
    volume,
    amount,
    commission: fees.commission,
    stampTax: fees.stampTax,
    totalFee: fees.totalFee,
    decisionLogId,
    reason: reason ? reason.slice(0, 480) : undefined,
    date
  });

  return {
    executed: true,
    trade,
    remainingCash,
    note: `买入 ${volume} ${isETF ? '份' : '股'} @ ¥${price.toFixed(precision)}，成交额 ¥${amount.toFixed(2)}（费用 ¥${fees.totalFee.toFixed(2)}）`
  };
}

/**
 * 执行模拟卖出（T+1 检查 + ETF 免印花税 + 实现净盈亏与持仓天数）
 */
export async function executeSell(params: {
  model: AIModel;
  stockCode: string;
  price: number;
  sellRatio?: number;
  date: string;
  decisionLogId?: number;
  reason?: string;
  cashOverride?: number;
  strategy?: UnifiedStrategyDTO;
}): Promise<ExecutionResult & { remainingCash?: number }> {
  const { model, stockCode, price, date, decisionLogId, reason, strategy } = params;

  const position = await Position.findOne({ where: { modelId: model.id, stockCode } });
  if (!position || Number(position.volume) <= 0) {
    return { executed: false, note: '当前未持有该标的，跳过卖出' };
  }

  const available = Number(position.availableVolume);
  if (available <= 0) {
    return { executed: false, note: '受 A 股 T+1 限制，当日买入份额暂不可卖出' };
  }

  const ratio = Math.min(1, Math.max(0.25, params.sellRatio ?? 1));
  let sellVolume = ratio >= 0.95 ? available : Math.floor((available * ratio) / 100) * 100;
  if (sellVolume <= 0) sellVolume = available;

  const isETF = isETFCode(stockCode);
  const precision = isETF ? 3 : 2;
  const amount = parseFloat((sellVolume * price).toFixed(2));
  const fees = calculateAShareFees('sell', amount, isETF);
  const avgCost = Number(position.avgCost);
  const costBasis = avgCost * sellVolume;
  const pnl = parseFloat((amount - costBasis - fees.totalFee).toFixed(2));
  const pnlPercent = costBasis > 0 ? parseFloat(((pnl / costBasis) * 100).toFixed(4)) : 0;

  const buyMs = new Date(String(position.buyDate)).getTime();
  const sellMs = new Date(date).getTime();
  const holdingDays = Math.max(1, Math.round((sellMs - buyMs) / 86400000));

  const state = await getModelCashAndAssets(model, strategy);
  const currentCash = params.cashOverride !== undefined ? params.cashOverride : state.cash;
  const remainingCash = parseFloat((currentCash + amount - fees.totalFee).toFixed(2));

  const leftVolume = Number(position.volume) - sellVolume;
  const leftAvailable = available - sellVolume;
  if (leftVolume <= 0) {
    await position.destroy();
  } else {
    const leftMarketValue = leftVolume * price;
    const leftPnl = (price - avgCost) * leftVolume;
    const leftPnlPct = avgCost > 0 ? ((price - avgCost) / avgCost) * 100 : 0;
    await position.update({
      volume: leftVolume,
      availableVolume: Math.max(0, leftAvailable),
      currentPrice: price,
      marketValue: parseFloat(leftMarketValue.toFixed(2)),
      unrealizedPnl: parseFloat(leftPnl.toFixed(2)),
      unrealizedPnlPercent: parseFloat(leftPnlPct.toFixed(4))
    });
  }

  const trade = await Trade.create({
    modelId: model.id,
    stockCode: position.stockCode,
    stockName: position.stockName,
    action: 'sell',
    price: parseFloat(price.toFixed(precision)),
    volume: sellVolume,
    amount,
    commission: fees.commission,
    stampTax: fees.stampTax,
    totalFee: fees.totalFee,
    pnl,
    pnlPercent,
    holdingDays,
    decisionLogId,
    reason: reason ? reason.slice(0, 480) : undefined,
    date
  });

  return {
    executed: true,
    trade,
    remainingCash,
    note: `卖出 ${sellVolume} ${isETF ? '份' : '股'} @ ¥${price.toFixed(precision)}，净盈亏 ${pnl >= 0 ? '+' : ''}¥${pnl.toFixed(2)}`
  };
}

/**
 * 盯市结算：按最新市价重估持仓与账户净值
 */
export async function markModelToMarket(
  model: AIModel,
  date: string,
  priceMap: Map<string, number>,
  cashOverride?: number,
  strategy?: UnifiedStrategyDTO
): Promise<Account> {
  const positions = await Position.findAll({ where: { modelId: model.id } });
  let totalMarketValue = 0;

  for (const pos of positions) {
    const latestPrice =
      priceMap.get(pos.stockCode) || Number(pos.currentPrice) || Number(pos.avgCost);
    const vol = Number(pos.volume);
    const avgCost = Number(pos.avgCost);
    const mv = vol * latestPrice;
    const upnl = (latestPrice - avgCost) * vol;
    const upnlPct = avgCost > 0 ? ((latestPrice - avgCost) / avgCost) * 100 : 0;

    totalMarketValue += mv;
    await pos.update({
      currentPrice: parseFloat(latestPrice.toFixed(4)),
      marketValue: parseFloat(mv.toFixed(2)),
      unrealizedPnl: parseFloat(upnl.toFixed(2)),
      unrealizedPnlPercent: parseFloat(upnlPct.toFixed(4))
    });
  }

  const prevAccount = await Account.findOne({
    where: { modelId: model.id, date: { [Op.lt]: date } },
    order: [['date', 'DESC']]
  });
  const existingToday = await Account.findOne({ where: { modelId: model.id, date } });

  const initialCapital = strategy?.initialCapital || Number(model.initialCapital) || 1000000;
  const cash =
    cashOverride !== undefined
      ? cashOverride
      : existingToday
        ? Number(existingToday.cash)
        : prevAccount
          ? Number(prevAccount.cash)
          : initialCapital;

  const totalAssets = parseFloat((cash + totalMarketValue).toFixed(2));
  const nav = parseFloat((totalAssets / initialCapital).toFixed(4));
  const prevNav = prevAccount ? Number(prevAccount.nav) : 1.0;
  const navChange = parseFloat((nav - prevNav).toFixed(4));
  const navChangePercent =
    prevNav > 0 ? parseFloat((((nav - prevNav) / prevNav) * 100).toFixed(4)) : 0;

  if (existingToday) {
    return await existingToday.update({
      nav,
      navChange,
      navChangePercent,
      totalAssets,
      cash: parseFloat(cash.toFixed(2)),
      positions: parseFloat(totalMarketValue.toFixed(2))
    });
  }

  return await Account.create({
    modelId: model.id,
    nav,
    navChange,
    navChangePercent,
    totalAssets,
    cash: parseFloat(cash.toFixed(2)),
    positions: parseFloat(totalMarketValue.toFixed(2)),
    date
  });
}

export async function markAllModelsToMarket(date?: string): Promise<void> {
  const strategy = await getActiveStrategy();
  const allPositions = await Position.findAll();
  const codes = Array.from(
    new Set([
      ...strategy.fixedSymbols,
      ...strategy.stockPool,
      ...allPositions.map((p) => p.stockCode)
    ])
  );

  const realtimeMap = await fetchRealtimeQuotesForCodes(codes);
  const dbQuotes = await getLatestStockQuotes(codes);
  const priceMap = new Map<string, number>();
  let latestDate = date || '';

  for (const q of dbQuotes) {
    priceMap.set(q.stockCode, q.close);
    if (!latestDate || q.date > latestDate) latestDate = q.date;
  }
  for (const [code, q] of realtimeMap.entries()) {
    priceMap.set(code, q.close);
    if (!date && q.date > latestDate) latestDate = q.date;
  }

  const settleDate = latestDate || new Date().toISOString().split('T')[0];
  const models = await AIModel.findAll({ where: { isActive: true } });
  for (const model of models) {
    await markModelToMarket(model, settleDate, priceMap, undefined, strategy);
  }
  logger.info(`已完成 ${models.length} 个活跃模型的实时盯市结算 (${settleDate})`);
}

/**
 * 执行一轮「同策略多模型实时交易竞技」回合
 * - 模式一（fixed）：所有模型收到完全相同的指定标的列表，逐一实时研判买/卖/观望
 * - 模式二（universe）：所有模型收到完全相同的候选范围实时行情表，各自自主挑选标的交易
 */
export async function runArenaRound(options: ArenaRoundOptions = {}): Promise<ArenaRoundSummary> {
  const strategy = await getActiveStrategy();
  const selectionMode: SelectionMode = options.selectionMode || strategy.selectionMode;
  const preferLLM = options.preferLLM !== false;
  const strictLLM = options.strictLLM === true;
  const fetchRealtime = options.fetchRealtime !== false;

  const whereModel: any = { isActive: true };
  if (options.modelIds && options.modelIds.length > 0) {
    whereModel.id = { [Op.in]: options.modelIds };
  }
  const models = await AIModel.findAll({ where: whereModel, order: [['id', 'ASC']] });

  const allOpenPositions = await Position.findAll({
    where: { modelId: { [Op.in]: models.map((m) => m.id) } }
  });
  const heldCodesAll = allOpenPositions.map((p) => p.stockCode);

  const activeSymbols =
    options.symbols && options.symbols.length > 0
      ? options.symbols
      : selectionMode === 'fixed'
        ? strategy.fixedSymbols
        : strategy.stockPool;

  const codesToPrice = Array.from(new Set([...activeSymbols, ...heldCodesAll]));

  // 1. 拉取真实实时行情（并写回 Market 表）
  let liveQuotes = new Map<string, any>();
  if (fetchRealtime) {
    liveQuotes = await fetchRealtimeQuotesForCodes(codesToPrice);
  }

  // 如果某些标的历史 K 线不足（例如刚新增的自定义 ETF），立即补拉 90 日真实日线
  const dbQuotes = await getLatestStockQuotes(codesToPrice);
  const missingHistoryCodes = activeSymbols.filter(
    (code) => !dbQuotes.some((q) => q.stockCode === code)
  );
  if (missingHistoryCodes.length > 0) {
    await syncMarketData(missingHistoryCodes, 90);
  }

  const priceMap = new Map<string, number>();
  const nameMap = new Map<string, string>(A_SHARE_UNIVERSE.map((s) => [s.code, s.name]));
  const sectorMap = new Map<string, string>(A_SHARE_UNIVERSE.map((s) => [s.code, s.sector]));
  let roundDate = options.date || '';

  for (const q of dbQuotes) {
    priceMap.set(q.stockCode, q.close);
    nameMap.set(q.stockCode, q.stockName);
    if (!roundDate && q.date > roundDate) roundDate = q.date;
  }
  for (const [code, q] of liveQuotes.entries()) {
    priceMap.set(code, q.close);
    nameMap.set(code, q.stockName);
    if (!options.date && q.date >= roundDate) roundDate = q.date;
  }
  if (!roundDate) roundDate = new Date().toISOString().split('T')[0];

  // 解锁满足 T+1 条件的昨日持仓
  await unlockTPlusOnePositions(roundDate);

  // 2. 预加载所有目标标的的近 25 日收盘价以计算一致的技术指标
  const recentBars = await Market.findAll({
    where: {
      stockCode: { [Op.in]: codesToPrice },
      date: { [Op.lte]: roundDate }
    },
    order: [['date', 'ASC']]
  });
  const closesByCode = new Map<string, number[]>();
  for (const bar of recentBars) {
    const arr = closesByCode.get(bar.stockCode) || [];
    arr.push(Number(bar.close));
    closesByCode.set(bar.stockCode, arr);
    if (!nameMap.has(bar.stockCode)) nameMap.set(bar.stockCode, bar.stockName);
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

  let totalDecisions = 0;
  let llmDecisions = 0;
  let fallbackDecisions = 0;
  let totalTrades = 0;
  const skippedModels: string[] = [];
  const results: ArenaRoundSummary['results'] = [];

  // 3. 对每个参赛模型执行完全相同的策略决策与模拟撮合
  for (const model of models) {
    const state = await getModelCashAndAssets(model, strategy);
    let runningCash = state.cash;
    const modelPositions = await Position.findAll({ where: { modelId: model.id } });
    const posMap = new Map(modelPositions.map((p) => [p.stockCode, p]));

    let modelDecisions = 0;
    let modelTrades = 0;
    let modelSkipped = false;

    if (selectionMode === 'fixed') {
      // 【模式一：指定标的一致交易】所有模型评估完全相同的 fixedSymbols
      for (const code of activeSymbols) {
        const price = priceMap.get(code) || 0;
        const name = nameMap.get(code) || code;
        if (price <= 0) continue;

        const closes = [...(closesByCode.get(code) || [])];
        if (closes.length === 0 || closes[closes.length - 1] !== price) closes.push(price);
        const indicators = QuantFallbackEngine.computeIndicators(closes.slice(-25));
        const pos = posMap.get(code);
        const avgCost = pos ? Number(pos.avgCost) : undefined;
        const upnlPct =
          pos && avgCost && avgCost > 0 ? ((price - avgCost) / avgCost) * 100 : undefined;

        const aiRes = await AIService.analyzeStock(
          model.id,
          {
            stockCode: code,
            stockName: name,
            assetType: isETFCode(code) ? 'etf' : 'stock',
            currentPrice: price,
            sector: sectorMap.get(code),
            date: roundDate,
            riskProfile: strategy.riskProfile,
            systemPrompt: strategy.systemPrompt,
            strategyRules,
            indicators,
            portfolio: {
              cash: runningCash,
              totalAssets: state.totalAssets,
              currentHoldingVolume: pos ? Number(pos.volume) : 0,
              availableVolume: pos ? Number(pos.availableVolume) : 0,
              avgCost,
              unrealizedPnlPercent: upnlPct
            }
          },
          { preferLLM, strictLLM, model }
        );

        if (aiRes.skipped) {
          modelSkipped = true;
          break;
        }

        const decision = await DecisionLog.create({
          modelId: model.id,
          date: roundDate,
          stockCode: code,
          stockName: name,
          action: aiRes.action,
          confidence: aiRes.confidence,
          reasoning: aiRes.reasoning,
          targetPrice: aiRes.expectedPrice,
          suggestedWeight: aiRes.suggestedWeight,
          executed: false,
          executionNote: aiRes.action === 'hold' ? '观望' : '待撮合',
          source: aiRes.source,
          selectionMode: 'fixed',
          strategyName: strategy.name,
          latencyMs: aiRes.latencyMs
        });

        modelDecisions++;
        totalDecisions++;
        if (aiRes.source === 'llm') llmDecisions++;
        else fallbackDecisions++;

        if (aiRes.action === 'buy') {
          const exec = await executeBuy({
            model,
            stockCode: code,
            stockName: name,
            price,
            targetWeight: aiRes.suggestedWeight,
            date: roundDate,
            decisionLogId: decision.id,
            reason: aiRes.reasoning,
            cashOverride: runningCash,
            strategy
          });
          if (exec.executed && exec.remainingCash !== undefined) {
            runningCash = exec.remainingCash;
            modelTrades++;
            totalTrades++;
          }
          await decision.update({ executed: exec.executed, executionNote: exec.note });
        } else if (aiRes.action === 'sell') {
          const exec = await executeSell({
            model,
            stockCode: code,
            price,
            sellRatio: 1,
            date: roundDate,
            decisionLogId: decision.id,
            reason: aiRes.reasoning,
            cashOverride: runningCash,
            strategy
          });
          if (exec.executed && exec.remainingCash !== undefined) {
            runningCash = exec.remainingCash;
            modelTrades++;
            totalTrades++;
          }
          await decision.update({ executed: exec.executed, executionNote: exec.note });
        }
      }
    } else {
      // 【模式二：给定范围自主选股】将整个候选范围的实时行情表交给模型自主筛选并下单
      const candidateCodes = Array.from(new Set([...activeSymbols, ...Array.from(posMap.keys())]));
      const candidates: UniverseCandidate[] = [];

      for (const code of candidateCodes) {
        const price = priceMap.get(code) || 0;
        if (price <= 0) continue;
        const closes = [...(closesByCode.get(code) || [])];
        if (closes.length === 0 || closes[closes.length - 1] !== price) closes.push(price);
        const indicators = QuantFallbackEngine.computeIndicators(closes.slice(-25));
        const pos = posMap.get(code);
        const avgCost = pos ? Number(pos.avgCost) : undefined;
        const upnlPct =
          pos && avgCost && avgCost > 0 ? ((price - avgCost) / avgCost) * 100 : undefined;

        candidates.push({
          stockCode: code,
          stockName: nameMap.get(code) || code,
          assetType: isETFCode(code) ? 'etf' : 'stock',
          sector: sectorMap.get(code),
          currentPrice: price,
          indicators,
          holdingVolume: pos ? Number(pos.volume) : 0,
          availableVolume: pos ? Number(pos.availableVolume) : 0,
          avgCost,
          unrealizedPnlPercent: upnlPct
        });
      }

      const uniRes = await AIService.analyzeUniverse(
        model.id,
        {
          date: roundDate,
          scopeLabel: strategy.universeScopeLabel,
          riskProfile: strategy.riskProfile,
          systemPrompt: strategy.systemPrompt,
          strategyRules,
          cash: runningCash,
          totalAssets: state.totalAssets,
          currentPositionsCount: modelPositions.length,
          candidates
        },
        { preferLLM, strictLLM, model }
      );

      if (uniRes.skipped) {
        modelSkipped = true;
      } else {
        // 先执行卖出回笼资金，再执行买入
        const orderedDecisions = [...uniRes.decisions].sort((a, b) => {
          const order = { sell: 0, buy: 1, hold: 2 };
          return order[a.action] - order[b.action];
        });

        for (const aiRes of orderedDecisions) {
          const price = priceMap.get(aiRes.stockCode) || 0;
          if (price <= 0) continue;

          const decision = await DecisionLog.create({
            modelId: model.id,
            date: roundDate,
            stockCode: aiRes.stockCode,
            stockName: aiRes.stockName,
            action: aiRes.action,
            confidence: aiRes.confidence,
            reasoning: aiRes.reasoning,
            targetPrice: aiRes.expectedPrice,
            suggestedWeight: aiRes.suggestedWeight,
            executed: false,
            executionNote: aiRes.action === 'hold' ? '自主观察' : '待撮合',
            source: aiRes.source,
            selectionMode: 'universe',
            strategyName: strategy.name,
            latencyMs: uniRes.latencyMs
          });

          modelDecisions++;
          totalDecisions++;
          if (aiRes.source === 'llm') llmDecisions++;
          else fallbackDecisions++;

          if (aiRes.action === 'sell') {
            const exec = await executeSell({
              model,
              stockCode: aiRes.stockCode,
              price,
              sellRatio: 1,
              date: roundDate,
              decisionLogId: decision.id,
              reason: aiRes.reasoning,
              cashOverride: runningCash,
              strategy
            });
            if (exec.executed && exec.remainingCash !== undefined) {
              runningCash = exec.remainingCash;
              modelTrades++;
              totalTrades++;
            }
            await decision.update({ executed: exec.executed, executionNote: exec.note });
          } else if (aiRes.action === 'buy') {
            const exec = await executeBuy({
              model,
              stockCode: aiRes.stockCode,
              stockName: aiRes.stockName,
              price,
              targetWeight: aiRes.suggestedWeight,
              date: roundDate,
              decisionLogId: decision.id,
              reason: aiRes.reasoning,
              cashOverride: runningCash,
              strategy
            });
            if (exec.executed && exec.remainingCash !== undefined) {
              runningCash = exec.remainingCash;
              modelTrades++;
              totalTrades++;
            }
            await decision.update({ executed: exec.executed, executionNote: exec.note });
          }
        }
      }
    }

    if (modelSkipped) skippedModels.push(model.name);

    const updatedAccount = await markModelToMarket(model, roundDate, priceMap, runningCash, strategy);
    results.push({
      modelId: model.id,
      modelName: model.name,
      decisions: modelDecisions,
      trades: modelTrades,
      nav: Number(updatedAccount.nav),
      totalAssets: Number(updatedAccount.totalAssets),
      skipped: modelSkipped
    });
  }

  logger.info(
    `同策略竞技回合完成 [${selectionMode}] (${roundDate})：策略「${strategy.name}」，决策 ${totalDecisions} 条（真实LLM:${llmDecisions} / 演示:${fallbackDecisions}），成交 ${totalTrades} 笔`
  );

  return {
    date: roundDate,
    selectionMode,
    strategyName: strategy.name,
    evaluatedSymbols: activeSymbols,
    modelsProcessed: models.length,
    decisionsCreated: totalDecisions,
    llmDecisions,
    fallbackDecisions,
    skippedModels,
    tradesExecuted: totalTrades,
    results
  };
}
