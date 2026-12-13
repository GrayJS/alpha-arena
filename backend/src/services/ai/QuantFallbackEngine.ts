import {
  AIRequest,
  AIResponse,
  UniverseAIRequest,
  UniverseAIResponse
} from './providers/BaseProvider';

/**
 * 本地演示量化引擎（未启用外部 LLM 开关时的透明回退演示引擎）
 * 严格遵循同一套统一基准策略参数（止损线、止盈线、单票上限、风控档位），
 * 仅在各模型因子权重敏感度上加入细微差异，用于本地零 Token 演示同策略下不同决策与收益的对比流程。
 */
export class QuantFallbackEngine {
  static computeIndicators(closes: number[]) {
    const n = closes.length;
    if (n === 0) {
      return { change1d: 0, change5d: 0, change20d: 0, ma5: 0, ma20: 0, rsi14: 50 };
    }

    const curr = closes[n - 1];
    const prev1 = n >= 2 ? closes[n - 2] : curr;
    const prev5 = n >= 6 ? closes[n - 6] : closes[0];
    const prev20 = n >= 21 ? closes[n - 21] : closes[0];

    const slice5 = closes.slice(-Math.min(5, n));
    const slice20 = closes.slice(-Math.min(20, n));
    const ma5 = slice5.reduce((a, b) => a + b, 0) / slice5.length;
    const ma20 = slice20.reduce((a, b) => a + b, 0) / slice20.length;

    const period = Math.min(14, n - 1);
    let gains = 0;
    let losses = 0;
    for (let i = n - period; i < n; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff > 0) gains += diff;
      else losses += Math.abs(diff);
    }
    const avgGain = period > 0 ? gains / period : 0;
    const avgLoss = period > 0 ? losses / period : 0;
    const rsi14 = avgLoss === 0 ? (avgGain > 0 ? 78 : 50) : 100 - 100 / (1 + avgGain / avgLoss);
    const precision = curr < 15 ? 3 : 2;

    return {
      change1d: prev1 > 0 ? parseFloat((((curr - prev1) / prev1) * 100).toFixed(2)) : 0,
      change5d: prev5 > 0 ? parseFloat((((curr - prev5) / prev5) * 100).toFixed(2)) : 0,
      change20d: prev20 > 0 ? parseFloat((((curr - prev20) / prev20) * 100).toFixed(2)) : 0,
      ma5: parseFloat(ma5.toFixed(precision)),
      ma20: parseFloat(ma20.toFixed(precision)),
      rsi14: parseFloat(rsi14.toFixed(1))
    };
  }

  /**
   * 计算统一策略下的单标的得分（不同模型在同等策略纪律下呈现轻微的因子侧重分歧）
   */
  private static scoreCandidate(
    price: number,
    ind: { change5d?: number; change20d?: number; ma5?: number; ma20?: number; rsi14?: number },
    riskProfile: string,
    modelSeed: number
  ) {
    const ma5 = ind.ma5 || price;
    const ma20 = ind.ma20 || price;
    const maSpreadPct = ma20 > 0 ? ((ma5 - ma20) / ma20) * 100 : 0;
    const rsi = ind.rsi14 ?? 50;
    const chg5 = ind.change5d ?? 0;
    const chg20 = ind.change20d ?? 0;

    // 统一策略为基准，按模型序号模拟不同大模型在判断趋势 vs 估值时的细微解读差异
    const trendBias = 0.8 + ((modelSeed * 17) % 5) * 0.12; // 0.80 ~ 1.28
    const reversionBias = 1.25 - ((modelSeed * 13) % 5) * 0.12; // 1.25 ~ 0.77

    let score = 0;
    if (riskProfile === 'aggressive') {
      score += maSpreadPct * 6.5 * trendBias + chg5 * 1.6 * trendBias;
      if (rsi > 50 && rsi < 75) score += 12;
      if (rsi >= 78) score -= 20;
    } else if (riskProfile === 'conservative') {
      if (rsi < 42) score += 24 * reversionBias;
      else if (rsi < 50 && chg5 < 0) score += 11 * reversionBias;
      if (rsi > 66) score -= 22;
      score += maSpreadPct * 2.8 * trendBias;
    } else {
      score += maSpreadPct * 5.2 * trendBias;
      score += chg5 * 1.1 * trendBias;
      if (rsi < 40) score += 14 * reversionBias;
      else if (rsi >= 45 && rsi <= 65) score += 9;
      if (rsi > 72) score -= 20;
      if (chg20 > 18 && rsi > 66) score -= 10 * reversionBias;
    }

    return { score, maSpreadPct, rsi, chg5, ma5, ma20 };
  }

  /**
   * 模式一：针对单个指定标的做决策
   */
  static analyze(request: AIRequest, modelSeed: number = 1, modelName?: string): AIResponse {
    const startedAt = Date.now();
    const price = request.currentPrice;
    const ind = request.indicators || { change1d: 0, change5d: 0, change20d: 0, ma5: price, ma20: price, rsi14: 50 };
    const port = request.portfolio;
    const rules = request.strategyRules;
    const risk = request.riskProfile || 'moderate';

    const hasHolding = (port?.currentHoldingVolume || 0) > 0;
    const canSell = (port?.availableVolume || 0) >= 100;
    const unrealized = port?.unrealizedPnlPercent ?? 0;

    const { score, maSpreadPct, rsi, chg5, ma5, ma20 } = this.scoreCandidate(price, ind, risk, modelSeed);

    const stopLossLine = rules?.stopLossPct ?? (risk === 'conservative' ? -6 : risk === 'aggressive' ? -10 : -8);
    const takeProfitLine = rules?.takeProfitPct ?? (risk === 'conservative' ? 10 : risk === 'aggressive' ? 22 : 15);
    const maxWeight = rules?.maxSingleWeight ?? 0.3;
    const buyThreshold = 10 + ((modelSeed * 7) % 6); // 10 ~ 15 轻微入场门槛差异
    const sellThreshold = -(11 + ((modelSeed * 5) % 6)); // -11 ~ -16 轻微离场门槛差异

    const precision = request.assetType === 'etf' || price < 15 ? 3 : 2;
    const tag = `[演示·${modelName || `Model#${modelSeed}`}] `;

    let action: 'buy' | 'sell' | 'hold' = 'hold';
    let confidence = 56;
    let suggestedWeight = Math.min(maxWeight, Math.max(0.15, maxWeight * (0.7 + ((modelSeed % 3) * 0.12))));
    let expectedPrice = price;
    let reasoning = '';

    if (hasHolding && canSell && unrealized <= stopLossLine) {
      action = 'sell';
      confidence = 87;
      expectedPrice = parseFloat((price * 0.96).toFixed(precision));
      reasoning = `${tag}遵循统一策略风控，${request.stockName}(${request.stockCode})当前浮亏 ${unrealized.toFixed(2)}% 已触及统一止损线(${stopLossLine}%)，MA5/MA20 偏离 ${maSpreadPct.toFixed(2)}%，果断执行止损离场。`;
    } else if (hasHolding && canSell && unrealized >= takeProfitLine && rsi >= 62) {
      action = 'sell';
      confidence = 83;
      expectedPrice = parseFloat((price * 1.01).toFixed(precision));
      reasoning = `${tag}${request.stockName}(${request.stockCode})浮盈达 +${unrealized.toFixed(2)}%（已达统一策略止盈区 ${takeProfitLine}%），且 RSI(14)=${rsi.toFixed(1)} 偏热，按纪律止盈兑现收益。`;
    } else if (hasHolding && canSell && score <= sellThreshold) {
      action = 'sell';
      confidence = Math.min(86, Math.round(62 + Math.abs(score) * 0.8));
      expectedPrice = parseFloat((price * 0.95).toFixed(precision));
      reasoning = `${tag}${request.stockName}(${request.stockCode})短线走弱（近5日 ${chg5.toFixed(2)}%，MA5 ¥${ma5} 相对 MA20 ¥${ma20} 偏离 ${maSpreadPct.toFixed(2)}%，RSI=${rsi.toFixed(1)}），执行卖出降仓。`;
    } else if (!hasHolding && score >= buyThreshold) {
      action = 'buy';
      confidence = Math.min(91, Math.round(60 + score * 0.85));
      expectedPrice = parseFloat((price * (1 + Math.min(0.16, Math.max(0.06, takeProfitLine / 140)))).toFixed(precision));
      reasoning = `${tag}${request.stockName}(${request.stockCode})现价 ¥${price}，${
        maSpreadPct >= 0
          ? `MA5(¥${ma5})站上MA20(¥${ma20})上方 ${maSpreadPct.toFixed(2)}%`
          : `RSI(14)=${rsi.toFixed(1)} 处于左侧回踩低吸区`
      }，近5日涨跌 ${chg5 >= 0 ? '+' : ''}${chg5.toFixed(2)}%，满足统一策略入场条件，建议配置 ${(suggestedWeight * 100).toFixed(0)}% 仓位。`;
    } else if (hasHolding && !canSell && score <= sellThreshold) {
      action = 'hold';
      confidence = 64;
      expectedPrice = parseFloat((price * 0.98).toFixed(precision));
      reasoning = `${tag}${request.stockName}(${request.stockCode})动能转弱，但受 A 股 T+1 制度限制当日可卖为 0，维持持有待次交易日处理。`;
    } else {
      action = 'hold';
      confidence = Math.min(74, Math.max(48, Math.round(54 + Math.abs(score) * 0.4)));
      expectedPrice = parseFloat((price * (1 + Math.max(-0.03, Math.min(0.04, maSpreadPct / 100)))).toFixed(precision));
      reasoning = `${tag}${request.stockName}(${request.stockCode})现价 ¥${price}，MA5=¥${ma5}、MA20=¥${ma20}、RSI(14)=${rsi.toFixed(1)}，当前在统一策略框架下胜率赔率一般，保持观望。`;
    }

    return {
      success: true,
      action,
      confidence,
      reasoning,
      stockCode: request.stockCode,
      stockName: request.stockName,
      expectedPrice,
      suggestedWeight: parseFloat(suggestedWeight.toFixed(2)),
      source: 'quant_fallback',
      latencyMs: Date.now() - startedAt
    };
  }

  /**
   * 模式二：给定范围自主选股（扫描全部候选池，自主挑出卖出标的 + 最看好的买入标的 + 观望标的）
   */
  static analyzeUniverse(
    request: UniverseAIRequest,
    modelSeed: number = 1,
    modelName?: string
  ): UniverseAIResponse {
    const startedAt = Date.now();
    const maxPicks = Math.max(2, request.strategyRules.stocksPerRound || 4);
    const decisions: AIResponse[] = [];

    // 1. 先检查所有已持仓标的是否触发卖出/止损/止盈
    const held = request.candidates.filter((c) => c.holdingVolume > 0);
    for (const c of held) {
      const res = this.analyze(
        {
          stockCode: c.stockCode,
          stockName: c.stockName,
          assetType: c.assetType,
          currentPrice: c.currentPrice,
          sector: c.sector,
          date: request.date,
          riskProfile: request.riskProfile,
          systemPrompt: request.systemPrompt,
          strategyRules: request.strategyRules,
          indicators: c.indicators,
          portfolio: {
            cash: request.cash,
            totalAssets: request.totalAssets,
            currentHoldingVolume: c.holdingVolume,
            availableVolume: c.availableVolume,
            avgCost: c.avgCost,
            unrealizedPnlPercent: c.unrealizedPnlPercent
          }
        },
        modelSeed,
        modelName
      );
      if (res.action === 'sell') {
        decisions.push(res);
      }
    }

    // 2. 在未持仓候选中打分排序，自主挑选排名靠前的标的
    const nonHeld = request.candidates
      .filter((c) => c.holdingVolume === 0)
      .map((c) => {
        const s = this.scoreCandidate(c.currentPrice, c.indicators, request.riskProfile, modelSeed);
        // 加入基于代码哈希与模型 ID 的确定性微调，模拟不同模型在同范围里选出不同心仪标的
        const codeHash = c.stockCode.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
        const preferenceNudge = (((codeHash * (modelSeed + 3)) % 11) - 5) * 1.1;
        return { cand: c, totalScore: s.score + preferenceNudge };
      })
      .sort((a, b) => b.totalScore - a.totalScore);

    const remainingSlots = Math.max(1, maxPicks - decisions.length);
    for (const { cand } of nonHeld.slice(0, remainingSlots)) {
      const res = this.analyze(
        {
          stockCode: cand.stockCode,
          stockName: cand.stockName,
          assetType: cand.assetType,
          currentPrice: cand.currentPrice,
          sector: cand.sector,
          date: request.date,
          riskProfile: request.riskProfile,
          systemPrompt: request.systemPrompt,
          strategyRules: request.strategyRules,
          indicators: cand.indicators,
          portfolio: {
            cash: request.cash,
            totalAssets: request.totalAssets,
            currentHoldingVolume: 0,
            availableVolume: 0
          }
        },
        modelSeed,
        modelName
      );
      decisions.push({
        ...res,
        reasoning: `[自主选股 · ${request.scopeLabel}] ${res.reasoning}`
      });
    }

    return {
      success: true,
      marketView: `从「${request.scopeLabel}」共 ${request.candidates.length} 只标的中自主筛选出 ${decisions.length} 只重点标的执行决策。`,
      decisions,
      source: 'quant_fallback',
      latencyMs: Date.now() - startedAt
    };
  }
}
