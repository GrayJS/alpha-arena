/**
 * 交易计算与量化指标服务
 * 用于计算 A 股交易费用、模型收益、净值、夏普比率、最大回撤、胜率、盈亏比与 Alpha
 */

import logger from '../utils/logger';

export interface TradeLike {
  action?: string;
  pnl?: number | string | null;
  holdingDays?: number | string | null;
}

export interface AShareFeeBreakdown {
  commission: number;
  stampTax: number;
  transferFee: number;
  totalFee: number;
}

/**
 * 计算 A 股与场内 ETF 真实交易费用
 * - 佣金：双边万分之 2.5，单笔最低 5 元
 * - 印花税：A 股卖出征收万分之 5（场内 ETF 免征印花税）
 * - 过户费：股票双边十万分之 1（ETF 免征）
 */
export const calculateAShareFees = (
  action: 'buy' | 'sell',
  amount: number,
  isETF: boolean = false
): AShareFeeBreakdown => {
  const safeAmount = Math.max(0, Number(amount) || 0);
  if (safeAmount === 0) {
    return { commission: 0, stampTax: 0, transferFee: 0, totalFee: 0 };
  }

  const commission = parseFloat(Math.max(5, safeAmount * 0.00025).toFixed(2));
  const stampTax = !isETF && action === 'sell' ? parseFloat((safeAmount * 0.0005).toFixed(2)) : 0;
  const transferFee = !isETF ? parseFloat((safeAmount * 0.00001).toFixed(2)) : 0;
  const totalFee = parseFloat((commission + stampTax + transferFee).toFixed(2));

  return { commission, stampTax, transferFee, totalFee };
};

/**
 * 计算单笔平仓交易净盈亏（扣除费用后）
 */
export const calculateTradePnL = (
  buyPrice: number,
  sellPrice: number,
  volume: number,
  totalFee: number = 0
): number => {
  return parseFloat(((sellPrice - buyPrice) * volume - totalFee).toFixed(2));
};

/**
 * 计算累计收益率（百分比）
 */
export const calculateTotalReturn = (initialNav: number, currentNav: number): number => {
  if (!initialNav || initialNav <= 0) return 0;
  return ((currentNav - initialNav) / initialNav) * 100;
};

/**
 * 计算年化收益率（百分比，按每年 252 个交易日）
 */
export const calculateAnnualizedReturn = (
  initialNav: number,
  currentNav: number,
  tradingDays: number
): number => {
  if (!initialNav || initialNav <= 0 || !currentNav || currentNav <= 0 || tradingDays <= 1) {
    return calculateTotalReturn(initialNav, currentNav);
  }
  const ratio = currentNav / initialNav;
  // 短周期避免极端指数放大，少于 5 个交易日时直接返回区间收益
  if (tradingDays < 5) {
    return (ratio - 1) * 100;
  }
  return (Math.pow(ratio, 252 / tradingDays) - 1) * 100;
};

/**
 * 计算日收益率序列
 */
export const calculateDailyReturns = (navs: number[]): number[] => {
  if (navs.length < 2) return [];
  const returns: number[] = [];
  for (let i = 1; i < navs.length; i++) {
    const prev = navs[i - 1];
    const curr = navs[i];
    if (prev > 0 && Number.isFinite(curr)) {
      returns.push((curr - prev) / prev);
    }
  }
  return returns;
};

/**
 * 计算年化夏普比率
 * @param returns 日收益率序列（小数形式，如 0.012 表示 1.2%）
 * @param annualRiskFreeRate 年化无风险利率（默认 2.5%）
 */
export const calculateSharpeRatio = (
  returns: number[],
  annualRiskFreeRate: number = 0.025
): number => {
  if (returns.length < 2) return 0;

  const dailyRiskFree = annualRiskFreeRate / 252;
  const excessReturns = returns.map((r) => r - dailyRiskFree);
  const avgExcess = excessReturns.reduce((sum, r) => sum + r, 0) / excessReturns.length;

  const variance =
    excessReturns.reduce((sum, r) => sum + Math.pow(r - avgExcess, 2), 0) /
    (excessReturns.length - 1);
  const stdDev = Math.sqrt(variance);

  if (!Number.isFinite(stdDev) || stdDev === 0) return 0;

  const sharpe = (avgExcess / stdDev) * Math.sqrt(252);
  return Number.isFinite(sharpe) ? sharpe : 0;
};

/**
 * 计算最大回撤（百分比正值，如 12.34 表示 12.34%）及回撤起止索引
 */
export const calculateMaxDrawdown = (
  navs: number[]
): { maxDrawdown: number; period: [number, number] } => {
  if (navs.length < 2) {
    return { maxDrawdown: 0, period: [0, 0] };
  }

  let peakNav = navs[0];
  let peakIdx = 0;
  let maxDrawdown = 0;
  let maxDrawdownStart = 0;
  let maxDrawdownEnd = 0;

  for (let i = 1; i < navs.length; i++) {
    if (navs[i] > peakNav) {
      peakNav = navs[i];
      peakIdx = i;
    }

    if (peakNav > 0) {
      const drawdown = (peakNav - navs[i]) / peakNav;
      if (drawdown > maxDrawdown) {
        maxDrawdown = drawdown;
        maxDrawdownStart = peakIdx;
        maxDrawdownEnd = i;
      }
    }
  }

  return {
    maxDrawdown: maxDrawdown * 100,
    period: [maxDrawdownStart, maxDrawdownEnd]
  };
};

/**
 * 计算回撤序列（百分比，<= 0，用于绘制回撤水下曲线）
 */
export const calculateDrawdownSeries = (navs: number[]): number[] => {
  let peak = 0;
  return navs.map((nav) => {
    if (nav > peak) peak = nav;
    if (peak <= 0) return 0;
    return parseFloat((((nav - peak) / peak) * 100).toFixed(2));
  });
};

/**
 * 计算胜率（仅统计已平仓卖出交易）
 */
export const calculateWinRate = (trades: TradeLike[]): number => {
  const closedTrades = trades.filter(
    (t) => t.action === 'sell' || (t.pnl !== null && t.pnl !== undefined)
  );
  if (closedTrades.length === 0) return 0;

  const profitableTrades = closedTrades.filter((t) => Number(t.pnl || 0) > 0).length;
  return (profitableTrades / closedTrades.length) * 100;
};

/**
 * 计算盈亏比（总盈利 / 总亏损绝对值）
 */
export const calculateProfitFactor = (trades: TradeLike[]): number => {
  const closedTrades = trades.filter(
    (t) => t.action === 'sell' || (t.pnl !== null && t.pnl !== undefined)
  );
  let grossProfit = 0;
  let grossLoss = 0;

  for (const t of closedTrades) {
    const pnl = Number(t.pnl || 0);
    if (pnl > 0) grossProfit += pnl;
    else if (pnl < 0) grossLoss += Math.abs(pnl);
  }

  if (grossLoss === 0) return grossProfit > 0 ? 9.99 : 0;
  return Math.min(99.99, grossProfit / grossLoss);
};

/**
 * 计算平均持仓天数
 */
export const calculateAvgHoldingDays = (trades: TradeLike[]): number => {
  const holdingDays = trades
    .map((t) => Number(t.holdingDays))
    .filter((d) => Number.isFinite(d) && d > 0);

  if (holdingDays.length === 0) return 0;
  return holdingDays.reduce((a, b) => a + b, 0) / holdingDays.length;
};

/**
 * 计算相对基准的超额收益 Alpha（百分点）
 */
export const calculateExcessReturn = (
  modelReturnPct: number,
  benchmarkReturnPct: number
): number => {
  return parseFloat((modelReturnPct - benchmarkReturnPct).toFixed(2));
};

logger.debug('交易计算服务已加载');
