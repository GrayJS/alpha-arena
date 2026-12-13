import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { AIModel, Account, Trade, Position } from '../models';
import {
  calculateAnnualizedReturn,
  calculateDailyReturns,
  calculateExcessReturn,
  calculateMaxDrawdown,
  calculateProfitFactor,
  calculateSharpeRatio,
  calculateWinRate
} from '../services/tradeCalculator';
import { getBenchmarkSeries } from '../services/dataSource';
import logger from '../utils/logger';

function getPeriodStartDate(period?: string): string | undefined {
  if (!period || period === 'total' || period === 'all') return undefined;
  const d = new Date();
  if (period === 'week' || period === '1w') d.setDate(d.getDate() - 10);
  else if (period === 'month' || period === '1m') d.setDate(d.getDate() - 35);
  else if (period === '3m') d.setDate(d.getDate() - 100);
  else return undefined;
  return d.toISOString().split('T')[0];
}

/**
 * 排行榜控制器（批量查询优化，消除 N+1）
 */
class LeaderboardController {
  private async computeLeaderboard(params: {
    sortBy?: string;
    sortOrder?: string;
    period?: string;
    riskProfile?: string;
  }) {
    const {
      sortBy = 'return',
      sortOrder = 'desc',
      period = 'total',
      riskProfile
    } = params;

    const modelWhere: any = { isActive: true };
    if (riskProfile && riskProfile !== 'all') {
      modelWhere.riskProfile = riskProfile;
    }

    const models = await AIModel.findAll({
      where: modelWhere,
      order: [['id', 'ASC']]
    });

    if (models.length === 0) return [];
    const modelIds = models.map((m) => m.id);
    const startDate = getPeriodStartDate(period);

    const accountWhere: any = { modelId: { [Op.in]: modelIds } };
    const tradeWhere: any = { modelId: { [Op.in]: modelIds } };
    if (startDate) {
      accountWhere.date = { [Op.gte]: startDate };
      tradeWhere.date = { [Op.gte]: startDate };
    }

    const [allAccounts, allTrades, allPositions, benchmark] = await Promise.all([
      Account.findAll({ where: accountWhere, order: [['date', 'ASC']] }),
      Trade.findAll({ where: tradeWhere, order: [['date', 'ASC']] }),
      Position.findAll({ where: { modelId: { [Op.in]: modelIds } } }),
      getBenchmarkSeries(startDate)
    ]);

    const benchmarkReturn =
      benchmark.length > 1
        ? parseFloat(((benchmark[benchmark.length - 1].nav - 1) * 100).toFixed(2))
        : 0;

    const accountsByModel = new Map<number, Account[]>();
    for (const acc of allAccounts) {
      const arr = accountsByModel.get(acc.modelId) || [];
      arr.push(acc);
      accountsByModel.set(acc.modelId, arr);
    }

    const tradesByModel = new Map<number, Trade[]>();
    for (const t of allTrades) {
      const arr = tradesByModel.get(t.modelId) || [];
      arr.push(t);
      tradesByModel.set(t.modelId, arr);
    }

    const positionsByModel = new Map<number, Position[]>();
    for (const p of allPositions) {
      const arr = positionsByModel.get(p.modelId) || [];
      arr.push(p);
      positionsByModel.set(p.modelId, arr);
    }

    const rows = models.map((model) => {
      const accounts = accountsByModel.get(model.id) || [];
      const trades = tradesByModel.get(model.id) || [];
      const positions = positionsByModel.get(model.id) || [];

      const navs = accounts.map((a) => Number(a.nav));
      const initialCapital = Number(model.initialCapital) || 1000000;
      const firstNav = navs[0] || 1;
      const latestAcc = accounts[accounts.length - 1];
      const currentNav = latestAcc ? Number(latestAcc.nav) : 1;
      const currentAssets = latestAcc ? Number(latestAcc.totalAssets) : initialCapital;
      const cash = latestAcc ? Number(latestAcc.cash) : initialCapital;
      const positionsValue = latestAcc ? Number(latestAcc.positions) : 0;

      const totalReturnNum =
        period === 'total' || period === 'all'
          ? (currentNav - 1) * 100
          : firstNav > 0
            ? ((currentNav - firstNav) / firstNav) * 100
            : 0;

      const annualizedReturnNum = calculateAnnualizedReturn(firstNav, currentNav, navs.length);
      const dailyReturns = calculateDailyReturns(navs);
      const sharpeNum = calculateSharpeRatio(dailyReturns);
      const { maxDrawdown } = calculateMaxDrawdown(navs);
      const winRateNum = calculateWinRate(trades);
      const profitFactorNum = calculateProfitFactor(trades);
      const alphaNum = calculateExcessReturn(totalReturnNum, benchmarkReturn);

      // 取最多 24 个采样点作为迷你趋势图（Sparkline）
      const sparkStep = Math.max(1, Math.floor(navs.length / 24));
      const sparkline: number[] = [];
      for (let i = 0; i < navs.length; i += sparkStep) {
        sparkline.push(parseFloat(navs[i].toFixed(4)));
      }
      if (navs.length > 0 && sparkline[sparkline.length - 1] !== parseFloat(navs[navs.length - 1].toFixed(4))) {
        sparkline.push(parseFloat(navs[navs.length - 1].toFixed(4)));
      }

      return {
        modelId: model.id,
        modelName: model.name,
        algorithm: model.algorithm,
        provider: model.provider || 'quant',
        modelIdentifier: model.modelName || model.algorithm,
        color: model.color || '#2563eb',
        riskProfile: model.riskProfile,
        currentNav: currentNav.toFixed(4),
        currentAssets: parseFloat(currentAssets.toFixed(2)),
        cash: parseFloat(cash.toFixed(2)),
        positionsValue: parseFloat(positionsValue.toFixed(2)),
        positionRatio:
          currentAssets > 0 ? parseFloat(((positionsValue / currentAssets) * 100).toFixed(1)) : 0,
        positionsCount: positions.length,
        totalReturn: totalReturnNum.toFixed(2),
        annualizedReturn: annualizedReturnNum.toFixed(2),
        alpha: alphaNum.toFixed(2),
        sharpeRatio: sharpeNum.toFixed(2),
        maxDrawdown: maxDrawdown.toFixed(2),
        winRate: `${winRateNum.toFixed(1)}%`,
        winRateNum: parseFloat(winRateNum.toFixed(1)),
        profitFactor: profitFactorNum.toFixed(2),
        totalTrades: trades.length,
        sparkline,
        startDate: accounts[0]?.date ? String(accounts[0].date) : null,
        endDate: latestAcc?.date ? String(latestAcc.date) : null
      };
    });

    rows.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'sharpe':
          cmp = parseFloat(a.sharpeRatio) - parseFloat(b.sharpeRatio);
          break;
        case 'drawdown':
          cmp = parseFloat(a.maxDrawdown) - parseFloat(b.maxDrawdown);
          break;
        case 'winRate':
          cmp = a.winRateNum - b.winRateNum;
          break;
        case 'alpha':
          cmp = parseFloat(a.alpha) - parseFloat(b.alpha);
          break;
        case 'trades':
          cmp = a.totalTrades - b.totalTrades;
          break;
        default:
          cmp = parseFloat(a.totalReturn) - parseFloat(b.totalReturn);
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });

    return rows.map((row, idx) => ({ rank: idx + 1, ...row }));
  }

  /**
   * 获取模型排行榜
   * GET /api/leaderboard
   */
  async getLeaderboard(req: Request, res: Response) {
    try {
      const { sortBy, sortOrder, period, riskProfile } = req.query as Record<string, string>;
      const data = await this.computeLeaderboard({ sortBy, sortOrder, period, riskProfile });
      res.json({ code: 0, data, message: 'success' });
    } catch (error) {
      logger.error('获取排行榜失败:', error);
      res.status(500).json({
        code: -1,
        message: '获取排行榜失败',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  /**
   * 获取 Top N 模型
   * GET /api/leaderboard/top
   */
  async getTopModels(req: Request, res: Response) {
    try {
      const { limit = '5', sortBy, sortOrder, period, riskProfile } = req.query as Record<string, string>;
      const all = await this.computeLeaderboard({ sortBy, sortOrder, period, riskProfile });
      const topN = all.slice(0, Math.max(1, Number(limit) || 5));
      res.json({ code: 0, data: topN, message: 'success' });
    } catch (error) {
      logger.error('获取 Top 模型失败:', error);
      res.status(500).json({
        code: -1,
        message: '获取 Top 模型失败',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }
}

export default new LeaderboardController();
