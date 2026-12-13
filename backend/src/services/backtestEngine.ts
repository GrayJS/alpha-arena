/**
 * 高速内存历史回测与帧级回放引擎（遵循当前全局统一策略与双模式选股规则）
 */

import { Op } from 'sequelize';
import { AIModel, Market } from '../models';
import { A_SHARE_UNIVERSE, BENCHMARK_CODE, isETFCode } from './dataSource';
import { getActiveStrategy } from './strategyService';
import {
  calculateAShareFees,
  calculateAnnualizedReturn,
  calculateDailyReturns,
  calculateExcessReturn,
  calculateMaxDrawdown,
  calculateProfitFactor,
  calculateSharpeRatio,
  calculateWinRate
} from './tradeCalculator';
import { getRiskLimits } from './tradingEngine';
import { QuantFallbackEngine } from './ai/QuantFallbackEngine';

export interface BacktestRequest {
  modelIds?: number[];
  startDate?: string;
  endDate?: string;
  initialCapital?: number;
  stockCodes?: string[];
}

interface SimPosition {
  stockCode: string;
  stockName: string;
  volume: number;
  availableVolume: number;
  avgCost: number;
  buyDate: string;
  lastTradeDate: string;
}

interface SimTradeEvent {
  date: string;
  modelId: number;
  modelName: string;
  modelColor: string;
  stockCode: string;
  stockName: string;
  action: 'buy' | 'sell';
  price: number;
  volume: number;
  amount: number;
  totalFee: number;
  pnl?: number;
  holdingDays?: number;
  reason: string;
}

export async function runHistoricalBacktest(req: BacktestRequest) {
  const strategy = await getActiveStrategy();
  const initialCapital = Math.max(100000, Number(req.initialCapital) || strategy.initialCapital);
  const stockCodes =
    Array.isArray(req.stockCodes) && req.stockCodes.length > 0
      ? req.stockCodes
      : strategy.selectionMode === 'fixed'
        ? strategy.fixedSymbols
        : strategy.stockPool;

  const modelWhere: any = {};
  if (Array.isArray(req.modelIds) && req.modelIds.length > 0) {
    modelWhere.id = { [Op.in]: req.modelIds };
  } else {
    modelWhere.isActive = true;
  }

  const models = await AIModel.findAll({ where: modelWhere, order: [['id', 'ASC']] });
  if (models.length === 0) throw new Error('没有可供回测的活跃模型');

  const dateWhere: any = {};
  if (req.startDate) dateWhere[Op.gte] = req.startDate;
  if (req.endDate) dateWhere[Op.lte] = req.endDate;

  const marketWhere: any = { stockCode: { [Op.in]: [...stockCodes, BENCHMARK_CODE] } };
  if (req.startDate || req.endDate) marketWhere.date = dateWhere;

  const bars = await Market.findAll({ where: marketWhere, order: [['date', 'ASC']] });
  if (bars.length === 0) throw new Error('选定时间区间内无可用市场行情数据');

  const dateSet = new Set<string>();
  const priceByDate = new Map<string, Map<string, number>>();
  const stockNameMap = new Map<string, string>(A_SHARE_UNIVERSE.map((s) => [s.code, s.name]));
  const stockSectorMap = new Map<string, string>(A_SHARE_UNIVERSE.map((s) => [s.code, s.sector]));
  const historyByStock = new Map<string, Array<{ date: string; close: number }>>();

  for (const bar of bars) {
    const d = String(bar.date);
    dateSet.add(d);
    if (!priceByDate.has(d)) priceByDate.set(d, new Map());
    priceByDate.get(d)!.set(bar.stockCode, Number(bar.close));
    stockNameMap.set(bar.stockCode, bar.stockName);

    if (bar.stockCode !== BENCHMARK_CODE) {
      const list = historyByStock.get(bar.stockCode) || [];
      list.push({ date: d, close: Number(bar.close) });
      historyByStock.set(bar.stockCode, list);
    }
  }

  const dates = Array.from(dateSet).sort();
  const baseBenchClose = priceByDate.get(dates[0])?.get(BENCHMARK_CODE) || 3500;
  const limits = getRiskLimits(strategy.riskProfile, strategy);
  const strategyRules = {
    strategyName: strategy.name,
    maxSingleWeight: strategy.maxSingleWeight,
    maxPositions: strategy.maxPositions,
    cashBuffer: strategy.cashBuffer,
    stopLossPct: strategy.stopLossPct,
    takeProfitPct: strategy.takeProfitPct,
    stocksPerRound: strategy.stocksPerRound
  };

  const states = new Map<
    number,
    {
      model: AIModel;
      cash: number;
      positions: Map<string, SimPosition>;
      navHistory: number[];
      trades: SimTradeEvent[];
    }
  >();

  for (const m of models) {
    states.set(m.id, { model: m, cash: initialCapital, positions: new Map(), navHistory: [], trades: [] });
  }

  const lastPrices = new Map<string, number>();
  const frames: Array<any> = [];

  for (let dayIdx = 0; dayIdx < dates.length; dayIdx++) {
    const date = dates[dayIdx];
    const rawDay = priceByDate.get(date) || new Map<string, number>();
    for (const [k, v] of rawDay.entries()) lastPrices.set(k, v);
    const dayPrices = new Map(lastPrices);
    const dayTrades: SimTradeEvent[] = [];

    const benchClose = dayPrices.get(BENCHMARK_CODE) || baseBenchClose;
    const benchmarkNav = parseFloat((benchClose / baseBenchClose).toFixed(4));
    const benchmarkReturn = parseFloat(((benchmarkNav - 1) * 100).toFixed(2));
    const benchmarkAssets = parseFloat((initialCapital * benchmarkNav).toFixed(2));

    const frameModels: Record<number, any> = {};

    for (const m of models) {
      const st = states.get(m.id)!;

      for (const pos of st.positions.values()) {
        if (pos.lastTradeDate < date) pos.availableVolume = pos.volume;
      }

      if (dayIdx >= 3) {
        const evalCodes =
          strategy.selectionMode === 'fixed'
            ? stockCodes
            : Array.from(new Set([...Array.from(st.positions.keys()), ...stockCodes]));

        let curPosVal = 0;
        for (const p of st.positions.values()) {
          curPosVal += p.volume * (dayPrices.get(p.stockCode) || p.avgCost);
        }
        const curAssets = st.cash + curPosVal;

        const decisionsToApply =
          strategy.selectionMode === 'fixed'
            ? evalCodes
                .map((code) => {
                  const price = dayPrices.get(code);
                  if (!price) return null;
                  const hist = (historyByStock.get(code) || []).filter((h) => h.date <= date);
                  const indicators = QuantFallbackEngine.computeIndicators(hist.slice(-25).map((h) => h.close));
                  const pos = st.positions.get(code);
                  const upnlPct = pos && pos.avgCost > 0 ? ((price - pos.avgCost) / pos.avgCost) * 100 : undefined;
                  return QuantFallbackEngine.analyze(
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
                        cash: st.cash,
                        totalAssets: curAssets,
                        currentHoldingVolume: pos?.volume || 0,
                        availableVolume: pos?.availableVolume || 0,
                        avgCost: pos?.avgCost,
                        unrealizedPnlPercent: upnlPct
                      }
                    },
                    m.id,
                    m.name
                  );
                })
                .filter(Boolean)
            : QuantFallbackEngine.analyzeUniverse(
                {
                  date,
                  scopeLabel: strategy.universeScopeLabel,
                  riskProfile: strategy.riskProfile,
                  systemPrompt: strategy.systemPrompt,
                  strategyRules,
                  cash: st.cash,
                  totalAssets: curAssets,
                  currentPositionsCount: st.positions.size,
                  candidates: evalCodes
                    .map((code) => {
                      const price = dayPrices.get(code);
                      if (!price) return null;
                      const hist = (historyByStock.get(code) || []).filter((h) => h.date <= date);
                      const indicators = QuantFallbackEngine.computeIndicators(hist.slice(-25).map((h) => h.close));
                      const pos = st.positions.get(code);
                      const upnlPct =
                        pos && pos.avgCost > 0 ? ((price - pos.avgCost) / pos.avgCost) * 100 : undefined;
                      return {
                        stockCode: code,
                        stockName: stockNameMap.get(code) || code,
                        assetType: (isETFCode(code) ? 'etf' : 'stock') as 'stock' | 'etf',
                        sector: stockSectorMap.get(code),
                        currentPrice: price,
                        indicators,
                        holdingVolume: pos?.volume || 0,
                        availableVolume: pos?.availableVolume || 0,
                        avgCost: pos?.avgCost,
                        unrealizedPnlPercent: upnlPct
                      };
                    })
                    .filter((c): c is NonNullable<typeof c> => Boolean(c))
                },
                m.id,
                m.name
              ).decisions;

        for (const decision of decisionsToApply as any[]) {
          const code = decision.stockCode;
          const price = dayPrices.get(code);
          if (!price || price <= 0) continue;
          const pos = st.positions.get(code);
          const isETF = isETFCode(code);

          if (decision.action === 'buy') {
            if (!pos && st.positions.size >= limits.maxPositions) continue;
            const weight = Math.min(limits.maxSingleWeight, Math.max(0.08, decision.suggestedWeight || 0.22));
            const existingVal = pos ? pos.volume * price : 0;
            const desired = Math.min(curAssets * weight, Math.max(0, curAssets * limits.maxSingleWeight - existingVal));
            const spendable = Math.max(0, st.cash - curAssets * limits.cashBuffer);
            const budget = Math.min(desired, spendable);
            let vol = Math.floor(budget / (price * 100)) * 100;
            if (vol < 100) continue;

            let amount = parseFloat((vol * price).toFixed(2));
            let fees = calculateAShareFees('buy', amount, isETF);
            while (vol >= 100 && amount + fees.totalFee > st.cash) {
              vol -= 100;
              amount = parseFloat((vol * price).toFixed(2));
              fees = calculateAShareFees('buy', amount, isETF);
            }
            if (vol < 100) continue;

            st.cash = parseFloat((st.cash - amount - fees.totalFee).toFixed(2));
            if (pos) {
              const newVol = pos.volume + vol;
              pos.avgCost = (pos.volume * pos.avgCost + amount + fees.totalFee) / newVol;
              pos.volume = newVol;
              pos.lastTradeDate = date;
            } else {
              st.positions.set(code, {
                stockCode: code,
                stockName: stockNameMap.get(code) || code,
                volume: vol,
                availableVolume: 0,
                avgCost: (amount + fees.totalFee) / vol,
                buyDate: date,
                lastTradeDate: date
              });
            }

            const evt: SimTradeEvent = {
              date,
              modelId: m.id,
              modelName: m.name,
              modelColor: m.color || '#2563eb',
              stockCode: code,
              stockName: stockNameMap.get(code) || code,
              action: 'buy',
              price,
              volume: vol,
              amount,
              totalFee: fees.totalFee,
              reason: decision.reasoning
            };
            st.trades.push(evt);
            dayTrades.push(evt);
          } else if (decision.action === 'sell' && pos && pos.availableVolume > 0) {
            const sellVol = pos.availableVolume;
            const amount = parseFloat((sellVol * price).toFixed(2));
            const fees = calculateAShareFees('sell', amount, isETF);
            const pnl = parseFloat((amount - pos.avgCost * sellVol - fees.totalFee).toFixed(2));
            const holdingDays = Math.max(
              1,
              Math.round((new Date(date).getTime() - new Date(pos.buyDate).getTime()) / 86400000)
            );

            st.cash = parseFloat((st.cash + amount - fees.totalFee).toFixed(2));
            const leftVol = pos.volume - sellVol;
            if (leftVol <= 0) st.positions.delete(code);
            else {
              pos.volume = leftVol;
              pos.availableVolume = 0;
            }

            const evt: SimTradeEvent = {
              date,
              modelId: m.id,
              modelName: m.name,
              modelColor: m.color || '#2563eb',
              stockCode: code,
              stockName: pos.stockName,
              action: 'sell',
              price,
              volume: sellVol,
              amount,
              totalFee: fees.totalFee,
              pnl,
              holdingDays,
              reason: decision.reasoning
            };
            st.trades.push(evt);
            dayTrades.push(evt);
          }
        }
      }

      let posValue = 0;
      for (const p of st.positions.values()) {
        posValue += p.volume * (dayPrices.get(p.stockCode) || p.avgCost);
      }
      const totalAssets = parseFloat((st.cash + posValue).toFixed(2));
      const nav = parseFloat((totalAssets / initialCapital).toFixed(4));
      const returnPct = parseFloat(((nav - 1) * 100).toFixed(2));
      st.navHistory.push(nav);

      frameModels[m.id] = {
        nav,
        totalAssets,
        returnPct,
        cash: parseFloat(st.cash.toFixed(2)),
        positionsValue: parseFloat(posValue.toFixed(2)),
        holdingsCount: st.positions.size
      };
    }

    frames.push({
      date,
      benchmarkNav,
      benchmarkReturn,
      benchmarkAssets,
      models: frameModels,
      trades: dayTrades
    });
  }

  const finalBenchReturn = frames[frames.length - 1]?.benchmarkReturn || 0;

  const summary = models
    .map((m) => {
      const st = states.get(m.id)!;
      const navs = st.navHistory;
      const finalNav = navs[navs.length - 1] || 1;
      const totalReturn = parseFloat(((finalNav - 1) * 100).toFixed(2));
      const annualizedReturn = parseFloat(calculateAnnualizedReturn(1, finalNav, navs.length).toFixed(2));
      const sharpeRatio = parseFloat(calculateSharpeRatio(calculateDailyReturns(navs)).toFixed(2));
      const { maxDrawdown } = calculateMaxDrawdown(navs);
      const winRate = parseFloat(calculateWinRate(st.trades).toFixed(1));
      const profitFactor = parseFloat(calculateProfitFactor(st.trades).toFixed(2));
      const totalFees = parseFloat(st.trades.reduce((s, t) => s + t.totalFee, 0).toFixed(2));

      return {
        modelId: m.id,
        modelName: m.name,
        color: m.color || '#2563eb',
        riskProfile: strategy.riskProfile,
        provider: m.provider || 'quant',
        finalNav,
        finalAssets: parseFloat((initialCapital * finalNav).toFixed(2)),
        totalReturn,
        annualizedReturn,
        alpha: calculateExcessReturn(totalReturn, finalBenchReturn),
        sharpeRatio,
        maxDrawdown: parseFloat(maxDrawdown.toFixed(2)),
        winRate,
        profitFactor,
        totalTrades: st.trades.length,
        totalFees
      };
    })
    .sort((a, b) => b.totalReturn - a.totalReturn);

  return {
    config: {
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      tradingDays: dates.length,
      initialCapital,
      stockCount: stockCodes.length,
      selectionMode: strategy.selectionMode,
      strategyName: strategy.name
    },
    benchmark: {
      name: '上证指数 Buy&Hold',
      totalReturn: finalBenchReturn,
      finalAssets: frames[frames.length - 1]?.benchmarkAssets || initialCapital
    },
    models: models.map((m) => ({
      id: m.id,
      name: m.name,
      color: m.color || '#2563eb',
      riskProfile: strategy.riskProfile,
      provider: m.provider || 'quant'
    })),
    summary,
    frames
  };
}
