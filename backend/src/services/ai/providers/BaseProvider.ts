/**
 * AI 服务提供商抽象基类与结构化解析器
 * 支持两种统一策略决策接口：
 * 1. analyze() — 模式一：针对单个指定股票/ETF 做实时研判
 * 2. analyzeUniverse() — 模式二：给定股票/ETF 候选范围，由模型自主挑选标的并决策
 */

export interface ProviderConfig {
  apiKey: string;
  baseUrl: string;
}

export interface TechnicalIndicators {
  change1d?: number;
  change5d?: number;
  change20d?: number;
  ma5?: number;
  ma20?: number;
  rsi14?: number;
  volumeRatio?: number;
}

export interface PortfolioContext {
  cash: number;
  totalAssets: number;
  currentHoldingVolume: number;
  availableVolume: number;
  avgCost?: number;
  unrealizedPnlPercent?: number;
}

export interface StrategyConstraintContext {
  strategyName?: string;
  maxSingleWeight?: number;
  maxPositions?: number;
  cashBuffer?: number;
  stopLossPct?: number;
  takeProfitPct?: number;
  stocksPerRound?: number;
}

export interface AIRequest {
  stockCode: string;
  stockName: string;
  assetType?: 'stock' | 'etf';
  currentPrice: number;
  sector?: string;
  date?: string;
  riskProfile?: 'conservative' | 'moderate' | 'aggressive' | string;
  systemPrompt?: string;
  strategyRules?: StrategyConstraintContext;
  indicators?: TechnicalIndicators;
  portfolio?: PortfolioContext;
  context?: string;
}

export interface AIResponse {
  success: boolean;
  action: 'buy' | 'sell' | 'hold';
  confidence: number;
  reasoning: string;
  stockCode: string;
  stockName: string;
  expectedPrice?: number;
  suggestedWeight?: number;
  source: 'llm' | 'quant_fallback';
  skipped?: boolean;
  latencyMs?: number;
  rawResponse?: any;
}

export interface UniverseCandidate {
  stockCode: string;
  stockName: string;
  assetType: 'stock' | 'etf';
  sector?: string;
  currentPrice: number;
  indicators: TechnicalIndicators;
  holdingVolume: number;
  availableVolume: number;
  avgCost?: number;
  unrealizedPnlPercent?: number;
}

export interface UniverseAIRequest {
  date: string;
  scopeLabel: string;
  riskProfile: string;
  systemPrompt: string;
  strategyRules: StrategyConstraintContext;
  cash: number;
  totalAssets: number;
  currentPositionsCount: number;
  candidates: UniverseCandidate[];
}

export interface UniverseAIResponse {
  success: boolean;
  marketView?: string;
  decisions: AIResponse[];
  source: 'llm' | 'quant_fallback';
  skipped?: boolean;
  latencyMs?: number;
  rawResponse?: any;
}

export abstract class BaseProvider {
  protected config: ProviderConfig;
  protected modelName: string;

  constructor(config: ProviderConfig, modelName: string) {
    this.config = config;
    this.modelName = modelName;
  }

  abstract analyze(request: AIRequest): Promise<AIResponse>;
  abstract analyzeUniverse(request: UniverseAIRequest): Promise<UniverseAIResponse>;
  abstract validate(): Promise<boolean>;

  protected buildSystemPrompt(request: AIRequest): string {
    const rules = request.strategyRules;
    const maxWeightPct = Math.round((rules?.maxSingleWeight ?? 0.3) * 100);
    const maxPos = rules?.maxPositions ?? 5;
    const stopLoss = rules?.stopLossPct ?? -8;
    const takeProfit = rules?.takeProfitPct ?? 15;

    const unifiedPart = request.systemPrompt
      ? request.systemPrompt
      : `请按稳健纪律在 A 股及场内 ETF 市场进行交易决策，单标的上限 ${maxWeightPct}%，最大持股 ${maxPos} 只，参考止损 ${stopLoss}%，止盈 ${takeProfit}%。`;

    return `${unifiedPart}

【强制执行规则与输出格式】
- 遵守中国 A 股与场内 ETF 规则：T+1（当日买入次日可卖，参考 availableVolume），买入按 100 股/份整数手，股票卖出含万 5 印花税，ETF 免印花税。
- 请严格输出纯 JSON（不要附加任何 Markdown 外文字），格式如下：
{"action":"buy|sell|hold","confidence":0-100整数,"expectedPrice":预期目标价数字,"suggestedWeight":建议仓位比例0到${(
      rules?.maxSingleWeight ?? 0.3
    ).toFixed(2)},"reasoning":"80到180字的中文专业分析逻辑"}`;
  }

  protected buildPrompt(request: AIRequest): string {
    const ind = request.indicators;
    const port = request.portfolio;
    const typeLabel = request.assetType === 'etf' ? '场内ETF基金（免印花税）' : 'A股股票';

    const indicatorLines = ind
      ? `
技术面实时指标：
- 近1日涨跌幅: ${ind.change1d !== undefined ? `${ind.change1d.toFixed(2)}%` : '未知'}
- 近5日涨跌幅: ${ind.change5d !== undefined ? `${ind.change5d.toFixed(2)}%` : '未知'}
- 近20日涨跌幅: ${ind.change20d !== undefined ? `${ind.change20d.toFixed(2)}%` : '未知'}
- 5日均线(MA5): ${ind.ma5 !== undefined ? `¥${ind.ma5}` : '未知'}
- 20日均线(MA20): ${ind.ma20 !== undefined ? `¥${ind.ma20}` : '未知'}
- RSI(14): ${ind.rsi14 !== undefined ? ind.rsi14.toFixed(1) : '未知'}`
      : '';

    const portfolioLines = port
      ? `
当前账户状态：
- 总资产: ¥${port.totalAssets.toFixed(2)}，可用现金: ¥${port.cash.toFixed(2)}
- 该标的持仓: ${port.currentHoldingVolume} 股/份（T+1 可卖 ${port.availableVolume} 股/份）${
          port.avgCost ? `，持仓成本: ¥${port.avgCost.toFixed(3)}` : ''
        }${
          port.unrealizedPnlPercent !== undefined
            ? `，当前浮盈亏: ${port.unrealizedPnlPercent.toFixed(2)}%`
            : ''
        }`
      : '';

    return `【模式一：指定标的实时研判】
交易日期: ${request.date || new Date().toISOString().split('T')[0]}
标的代码: ${request.stockCode}（${typeLabel}）
标的名称: ${request.stockName}${request.sector ? ` · ${request.sector}` : ''}
当前实时价: ¥${request.currentPrice}${indicatorLines}${portfolioLines}${
      request.context ? `\n补充说明: ${request.context}` : ''
    }

请严格按 JSON 格式给出你的实时决策。`;
  }

  protected buildUniverseSystemPrompt(request: UniverseAIRequest): string {
    const r = request.strategyRules;
    const maxPicks = r.stocksPerRound || 4;
    const maxWeight = (r.maxSingleWeight || 0.3).toFixed(2);
    return `${request.systemPrompt}

【模式二：给定范围自主选股决策格式要求】
- 你需要从下方给定的 A 股/ETF 候选范围中，**自主筛选**本轮最值得操作（买入/卖出）或重点跟踪（观望）的 2~${maxPicks} 只标的。
- 严格遵守 A 股 T+1（仅有 availableVolume > 0 的已持仓标的才可卖出）、100 股整数手与单标的上限 ${maxWeight}。
- 请严格输出纯 JSON，格式如下：
{"marketView":"一句话整体市场与配置思路","decisions":[{"stockCode":"6位代码","action":"buy|sell|hold","confidence":0-100整数,"expectedPrice":目标价,"suggestedWeight":0.1到${maxWeight},"reasoning":"60到140字的中文选择与交易理由"}]}`;
  }

  protected buildUniverseUserPrompt(request: UniverseAIRequest): string {
    const lines = request.candidates.map((c) => {
      const ind = c.indicators;
      const holdingText =
        c.holdingVolume > 0
          ? `已持${c.holdingVolume}(可卖${c.availableVolume}, 浮盈${(c.unrealizedPnlPercent ?? 0).toFixed(1)}%)`
          : '未持仓';
      return `- ${c.stockCode} ${c.stockName} [${c.assetType === 'etf' ? 'ETF' : '股票'}/${c.sector || '-'}] | 现价¥${c.currentPrice} | 1日${(ind.change1d ?? 0).toFixed(2)}% | 5日${(ind.change5d ?? 0).toFixed(2)}% | 20日${(ind.change20d ?? 0).toFixed(2)}% | MA5=${ind.ma5 ?? '-'} MA20=${ind.ma20 ?? '-'} | RSI=${ind.rsi14 ?? '-'} | ${holdingText}`;
    });

    return `【模式二：给定范围自主选股实时快照】
日期: ${request.date}
候选范围: ${request.scopeLabel}（共 ${request.candidates.length} 只标的）
账户状态: 总资产 ¥${request.totalAssets.toFixed(2)}，可用现金 ¥${request.cash.toFixed(2)}，当前持股数 ${request.currentPositionsCount}/${request.strategyRules.maxPositions || 5}

候选标的实时行情与指标：
${lines.join('\n')}

请从上述范围内自主选出你本轮最看好的买入标的、需要止盈/止损的卖出标的（若有）或核心观察标的，严格输出 JSON。`;
  }

  protected parseResponse(content: string, request: AIRequest): AIResponse {
    const fallback: AIResponse = {
      success: true,
      action: 'hold',
      confidence: 55,
      reasoning: content.trim() || '当前信号不明确，建议观望。',
      stockCode: request.stockCode,
      stockName: request.stockName,
      expectedPrice: request.currentPrice,
      suggestedWeight: 0.2,
      source: 'llm'
    };

    if (!content || !content.trim()) {
      return { ...fallback, success: false, reasoning: '模型返回空内容' };
    }

    try {
      const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const jsonCandidate = fenced ? fenced[1] : content.match(/\{[\s\S]*\}/)?.[0];
      if (jsonCandidate) {
        const parsed = JSON.parse(jsonCandidate);
        const actionRaw = String(parsed.action || 'hold').toLowerCase();
        const action: 'buy' | 'sell' | 'hold' =
          actionRaw === 'buy' || actionRaw === 'sell' ? actionRaw : 'hold';
        const confidence = Math.min(100, Math.max(0, Math.round(Number(parsed.confidence) || 60)));
        const expectedPrice = Number(parsed.expectedPrice || parsed.expected_price);
        const suggestedWeight = Number(parsed.suggestedWeight || parsed.suggested_weight);

        return {
          success: true,
          action,
          confidence,
          reasoning: String(parsed.reasoning || parsed.reason || fallback.reasoning).trim(),
          stockCode: request.stockCode,
          stockName: request.stockName,
          expectedPrice:
            Number.isFinite(expectedPrice) && expectedPrice > 0
              ? parseFloat(expectedPrice.toFixed(request.assetType === 'etf' ? 3 : 2))
              : request.currentPrice,
          suggestedWeight:
            Number.isFinite(suggestedWeight) && suggestedWeight > 0
              ? Math.min(0.6, Math.max(0.05, suggestedWeight))
              : 0.2,
          source: 'llm'
        };
      }
    } catch {
      // fallback to regex
    }

    const actionMatch = content.match(/ACTION:\s*(buy|sell|hold)/i);
    const confidenceMatch = content.match(/CONFIDENCE:\s*(\d+)/i);
    const reasoningMatch = content.match(/REASONING:\s*([\s\S]+?)(?=EXPECTED_PRICE|$)/i);
    const priceMatch = content.match(/EXPECTED_PRICE:\s*(\d+\.?\d*)/i);

    return {
      ...fallback,
      action: actionMatch ? (actionMatch[1].toLowerCase() as 'buy' | 'sell' | 'hold') : fallback.action,
      confidence: confidenceMatch
        ? Math.min(100, Math.max(0, parseInt(confidenceMatch[1], 10)))
        : fallback.confidence,
      reasoning: reasoningMatch ? reasoningMatch[1].trim() : fallback.reasoning,
      expectedPrice: priceMatch ? parseFloat(priceMatch[1]) : request.currentPrice
    };
  }

  protected parseUniverseResponse(content: string, request: UniverseAIRequest): UniverseAIResponse {
    const candidateMap = new Map(request.candidates.map((c) => [c.stockCode, c]));
    try {
      const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const jsonCandidate = fenced ? fenced[1] : content.match(/\{[\s\S]*\}/)?.[0];
      if (!jsonCandidate) {
        return { success: false, decisions: [], source: 'llm' };
      }

      const parsed = JSON.parse(jsonCandidate);
      const rawList = Array.isArray(parsed.decisions) ? parsed.decisions : [];
      const decisions: AIResponse[] = [];

      for (const item of rawList) {
        const code = String(item.stockCode || item.code || '').replace(/\.(SH|SZ|BJ)$/i, '').trim();
        const cand = candidateMap.get(code);
        if (!cand) continue;

        const actionRaw = String(item.action || 'hold').toLowerCase();
        const action: 'buy' | 'sell' | 'hold' =
          actionRaw === 'buy' || actionRaw === 'sell' ? actionRaw : 'hold';
        const expectedPrice = Number(item.expectedPrice || item.expected_price);
        const suggestedWeight = Number(item.suggestedWeight || item.suggested_weight);

        decisions.push({
          success: true,
          stockCode: cand.stockCode,
          stockName: cand.stockName,
          action,
          confidence: Math.min(100, Math.max(0, Math.round(Number(item.confidence) || 65))),
          reasoning: String(item.reasoning || item.reason || '基于统一策略自主筛选').trim(),
          expectedPrice:
            Number.isFinite(expectedPrice) && expectedPrice > 0
              ? parseFloat(expectedPrice.toFixed(cand.assetType === 'etf' ? 3 : 2))
              : cand.currentPrice,
          suggestedWeight:
            Number.isFinite(suggestedWeight) && suggestedWeight > 0
              ? Math.min(request.strategyRules.maxSingleWeight || 0.35, Math.max(0.08, suggestedWeight))
              : 0.22,
          source: 'llm'
        });
      }

      return {
        success: decisions.length > 0,
        marketView: parsed.marketView ? String(parsed.marketView) : undefined,
        decisions,
        source: 'llm'
      };
    } catch {
      return { success: false, decisions: [], source: 'llm' };
    }
  }

  protected async fetchWithTimeout(
    url: string,
    options: RequestInit,
    timeoutMs: number = 30000
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}
