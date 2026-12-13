export interface ApiResponse<T = any> {
  code: number;
  data: T;
  message: string;
}

export type SelectionMode = 'fixed' | 'universe';
export type TriggerMode = 'hybrid' | 'interval' | 'alert' | 'manual';

export interface UnifiedStrategy {
  id: number;
  name: string;
  description: string;
  selectionMode: SelectionMode;
  systemPrompt: string;
  riskProfile: 'conservative' | 'moderate' | 'aggressive';
  initialCapital: number;
  maxSingleWeight: number;
  maxPositions: number;
  cashBuffer: number;
  stopLossPct: number;
  takeProfitPct: number;
  fixedSymbols: string[];
  stockPool: string[];
  universeScopeLabel: string;
  stocksPerRound: number;
  monitorEnabled: boolean;
  monitorIntervalSec: number;
  tradingHoursOnly: boolean;
  triggerMode: TriggerMode;
  decisionIntervalMin: number;
  alertPriceChangePct: number;
  alertTriggerOnStopTake: boolean;
  alertCooldownMin: number;
  autoUseStrictLLM: boolean;
  isActive: boolean;
  updatedAt?: string;
}

export interface AShareSessionInfo {
  isTradingSession: boolean;
  sessionCode: 'morning' | 'afternoon' | 'lunch_break' | 'pre_open' | 'after_close' | 'weekend';
  sessionLabel: string;
  shanghaiTime: string;
  shanghaiDate: string;
}

export interface MonitorAlertItem {
  id: string;
  type: 'price_surge' | 'price_drop' | 'stop_loss' | 'take_profit';
  stockCode: string;
  stockName: string;
  detail: string;
  valuePct: number;
  detectedAt: string;
}

export interface MonitorEventItem {
  id: string;
  type: 'poll' | 'alert' | 'round_start' | 'round_done' | 'config' | 'standby';
  message: string;
  timestamp: string;
  meta?: Record<string, any>;
}

export interface MonitorStatus {
  started: boolean;
  monitorEnabled: boolean;
  activeNow: boolean;
  isPolling: boolean;
  isRunningRound: boolean;
  session: AShareSessionInfo;
  config: {
    monitorIntervalSec: number;
    tradingHoursOnly: boolean;
    triggerMode: TriggerMode;
    decisionIntervalMin: number;
    alertPriceChangePct: number;
    alertTriggerOnStopTake: boolean;
    alertCooldownMin: number;
    autoUseStrictLLM: boolean;
    selectionMode: SelectionMode;
  } | null;
  lastPollAt: string | null;
  lastDecisionAt: string | null;
  nextDecisionAt: string | null;
  lastTriggerReason: string | null;
  totalPolls: number;
  totalAutoRounds: number;
  activeAlerts: MonitorAlertItem[];
  watchedQuotes: Array<{
    code: string;
    name: string;
    price: number;
    changePercent: number;
    deltaFromBaselinePct: number;
    date: string;
  }>;
  recentEvents: MonitorEventItem[];
}

export interface StrategyPreset {
  key: string;
  name: string;
  description: string;
  riskProfile: 'conservative' | 'moderate' | 'aggressive';
  initialCapital: number;
  maxSingleWeight: number;
  maxPositions: number;
  cashBuffer: number;
  stopLossPct: number;
  takeProfitPct: number;
  stocksPerRound: number;
  systemPrompt: string;
}

export interface UniverseScopePreset {
  key: string;
  label: string;
  codes: string[];
}

export interface CatalogInstrument {
  code: string;
  name: string;
  assetType: 'stock' | 'etf';
  sector: string;
  price: number | null;
  changePercent: number | null;
  date: string | null;
}

export interface StrategyPayload {
  strategy: UnifiedStrategy;
  presets: StrategyPreset[];
  scopePresets: UniverseScopePreset[];
  catalog: CatalogInstrument[];
}

export interface DecisionMatrixCell {
  action: 'buy' | 'sell' | 'hold';
  confidence: number;
  targetPrice: number | null;
  executed: boolean;
  executionNote: string;
  reasoning: string;
  source: 'llm' | 'quant_fallback';
}

export interface DecisionMatrixRow {
  stockCode: string;
  stockName: string;
  selectionMode: SelectionMode | string;
  buys: number;
  sells: number;
  holds: number;
  coveredModels: number;
  totalModels: number;
  divergent: boolean;
  consensus: string;
  byModel: Record<number, DecisionMatrixCell>;
}

export interface DecisionMatrix {
  date: string | null;
  rows: DecisionMatrixRow[];
}

export interface IndexQuote {
  code: string;
  tsCode: string;
  name: string;
  price: number;
  preClose: number;
  change: number;
  changePercent: number;
  tradeDate: string;
  source: 'tencent' | 'tushare' | 'database' | 'simulated';
}

export interface ArenaModelCard {
  id: number;
  name: string;
  algorithm: string;
  provider: string;
  modelName: string;
  riskProfile: 'conservative' | 'moderate' | 'aggressive' | string;
  color: string;
  initialCapital: number;
  currentNav: number;
  totalAssets: number;
  cash: number;
  positionsValue: number;
  positionRatio: number;
  totalReturn: number;
  periodReturn: number;
  alpha: number;
  sharpeRatio: number;
  maxDrawdown: number;
  winRate: number;
  totalTrades: number;
  openPositionsCount: number;
}

export interface TradeItem {
  id: number;
  modelId: number;
  modelName: string;
  modelColor?: string;
  algorithm?: string;
  stockCode: string;
  stockName: string;
  action: 'buy' | 'sell';
  price: number;
  volume: number;
  amount: number;
  commission: number;
  stampTax: number;
  totalFee: number;
  pnl: number | null;
  pnlPercent: number | null;
  holdingDays: number | null;
  decisionLogId?: number | null;
  reason?: string | null;
  date: string;
  createdAt?: string;
}

export interface DecisionLogItem {
  id: number;
  modelId: number;
  modelName: string;
  modelColor: string;
  provider: string;
  date: string;
  stockCode: string;
  stockName: string;
  action: 'buy' | 'sell' | 'hold';
  confidence: number;
  reasoning: string;
  targetPrice: number | null;
  suggestedWeight: number | null;
  executed: boolean;
  executionNote: string;
  source: 'llm' | 'quant_fallback';
  selectionMode?: SelectionMode | string;
  strategyName?: string;
  latencyMs: number | null;
  createdAt?: string;
}

export interface PositionItem {
  id: number;
  modelId: number;
  modelName: string;
  modelColor: string;
  stockCode: string;
  stockName: string;
  volume: number;
  availableVolume: number;
  avgCost: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnl: number;
  unrealizedPnlPercent: number;
  buyDate: string;
  lastTradeDate: string;
}

export interface ArenaOverview {
  range: string;
  latestDate: string | null;
  strategy: UnifiedStrategy;
  providersReadyCount: number;
  indices: Record<string, IndexQuote>;
  benchmark: {
    code: string;
    name: string;
    totalReturn: number;
    finalAssets: number;
  };
  highlights: {
    highest: ArenaModelCard | null;
    lowest: ArenaModelCard | null;
  };
  models: ArenaModelCard[];
  chartSeries: Array<Record<string, any>>;
  decisionMatrix: DecisionMatrix;
  trades: TradeItem[];
  decisions: DecisionLogItem[];
  positions: PositionItem[];
}

export interface LeaderboardItem {
  rank: number;
  modelId: number;
  modelName: string;
  algorithm: string;
  provider: string;
  modelIdentifier: string;
  color: string;
  riskProfile: string;
  currentNav: string;
  currentAssets: number;
  cash: number;
  positionsValue: number;
  positionRatio: number;
  positionsCount: number;
  totalReturn: string;
  annualizedReturn: string;
  alpha: string;
  sharpeRatio: string;
  maxDrawdown: string;
  winRate: string;
  winRateNum: number;
  profitFactor: string;
  totalTrades: number;
  sparkline: number[];
  startDate: string | null;
  endDate: string | null;
}

export interface ModelEntity {
  id: number;
  name: string;
  algorithm: string;
  provider?: string;
  modelName?: string;
  systemPrompt?: string;
  initialCapital: number;
  color: string;
  description?: string;
  riskProfile: 'conservative' | 'moderate' | 'aggressive' | string;
  userId?: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AIProviderInfo {
  name: string;
  displayName: string;
  baseUrl: string;
  models: string[];
  enabled: boolean;
  configured: boolean;
  requiresKey: boolean;
  ready: boolean;
}

export interface AIAnalysisResult {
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
}

export interface StockQuote {
  stockCode: string;
  stockName: string;
  assetType?: 'stock' | 'etf';
  sector?: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
  change: number;
  changePercent: number;
  date: string;
}

export interface BacktestFrame {
  date: string;
  benchmarkNav: number;
  benchmarkReturn: number;
  benchmarkAssets: number;
  models: Record<
    number,
    {
      nav: number;
      totalAssets: number;
      returnPct: number;
      cash: number;
      positionsValue: number;
      holdingsCount: number;
    }
  >;
  trades: Array<{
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
  }>;
}

export interface BacktestSummaryItem {
  modelId: number;
  modelName: string;
  color: string;
  riskProfile: string;
  provider: string;
  finalNav: number;
  finalAssets: number;
  totalReturn: number;
  annualizedReturn: number;
  alpha: number;
  sharpeRatio: number;
  maxDrawdown: number;
  winRate: number;
  profitFactor: number;
  totalTrades: number;
  totalFees: number;
}

export interface BacktestResult {
  config: {
    startDate: string;
    endDate: string;
    tradingDays: number;
    initialCapital: number;
    stockCount: number;
    selectionMode?: SelectionMode;
    strategyName?: string;
  };
  benchmark: {
    name: string;
    totalReturn: number;
    finalAssets: number;
  };
  models: Array<{
    id: number;
    name: string;
    color: string;
    riskProfile: string;
    provider: string;
  }>;
  summary: BacktestSummaryItem[];
  frames: BacktestFrame[];
}

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  role: 'user' | 'admin';
}
