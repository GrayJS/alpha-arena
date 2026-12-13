import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { Account, AIModel } from '../models';
import {
  calculateAnnualizedReturn,
  calculateDailyReturns,
  calculateDrawdownSeries,
  calculateExcessReturn,
  calculateMaxDrawdown,
  calculateSharpeRatio
} from '../services/tradeCalculator';
import { getBenchmarkSeries } from '../services/dataSource';
import logger from '../utils/logger';

/**
 * 账户数据控制器
 */
class AccountController {
  /**
   * 获取单个模型净值、回撤曲线与基准对比数据
   * GET /api/accounts/:modelId/nav
   */
  async getNavData(req: Request, res: Response) {
    try {
      const { modelId } = req.params;
      const { startDate, endDate } = req.query;

      const where: any = { modelId: Number(modelId) };
      if (startDate || endDate) {
        where.date = {};
        if (startDate) where.date[Op.gte] = String(startDate);
        if (endDate) where.date[Op.lte] = String(endDate);
      }

      const [accounts, benchmark] = await Promise.all([
        Account.findAll({
          where,
          include: [
            {
              model: AIModel,
              as: 'model',
              attributes: ['id', 'name', 'color', 'initialCapital']
            }
          ],
          order: [['date', 'ASC']]
        }),
        getBenchmarkSeries(
          startDate ? String(startDate) : undefined,
          endDate ? String(endDate) : undefined
        )
      ]);

      const benchMap = new Map(benchmark.map((b) => [b.date, b]));
      const navs = accounts.map((a) => Number(a.nav));
      const drawdowns = calculateDrawdownSeries(navs);

      const firstDate = accounts[0] ? String(accounts[0].date) : undefined;
      const firstBenchClose = firstDate ? benchMap.get(firstDate)?.close || benchmark[0]?.close || 1 : 1;

      const navData = accounts.map((account, idx) => {
        const dStr = String(account.date);
        const bench = benchMap.get(dStr);
        const benchmarkNav =
          bench && firstBenchClose > 0 ? parseFloat((bench.close / firstBenchClose).toFixed(4)) : null;

        return {
          date: dStr,
          nav: parseFloat(Number(account.nav).toFixed(4)),
          benchmarkNav,
          drawdown: drawdowns[idx] ?? 0,
          navChange: parseFloat(Number(account.navChange).toFixed(4)),
          navChangePercent: parseFloat(Number(account.navChangePercent).toFixed(2)),
          totalAssets: parseFloat(Number(account.totalAssets).toFixed(2)),
          cash: parseFloat(Number(account.cash).toFixed(2)),
          positions: parseFloat(Number(account.positions).toFixed(2))
        };
      });

      const initialNav = navs[0] || 1;
      const currentNav = navs[navs.length - 1] || 1;
      const totalReturnNum = ((currentNav - initialNav) / initialNav) * 100;
      const annualizedReturn = calculateAnnualizedReturn(initialNav, currentNav, navs.length);
      const sharpeRatio = calculateSharpeRatio(calculateDailyReturns(navs));
      const { maxDrawdown } = calculateMaxDrawdown(navs);
      const latestBenchNav = navData[navData.length - 1]?.benchmarkNav ?? 1;
      const benchmarkReturn = (latestBenchNav - 1) * 100;
      const alpha = calculateExcessReturn(totalReturnNum, benchmarkReturn);

      res.json({
        code: 0,
        data: {
          list: navData,
          stats: {
            initialNav: initialNav.toFixed(4),
            currentNav: currentNav.toFixed(4),
            totalReturn: `${totalReturnNum.toFixed(2)}%`,
            totalReturnNum: parseFloat(totalReturnNum.toFixed(2)),
            annualizedReturn: parseFloat(annualizedReturn.toFixed(2)),
            alpha,
            sharpeRatio: parseFloat(sharpeRatio.toFixed(2)),
            maxDrawdown: parseFloat(maxDrawdown.toFixed(2)),
            period: navData.length
          }
        },
        message: 'success'
      });
    } catch (error) {
      logger.error('获取净值数据失败:', error);
      res.status(500).json({
        code: -1,
        message: '获取净值数据失败',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  /**
   * 获取多个模型的净值对比数据
   * GET /api/accounts/compare
   */
  async compareModels(req: Request, res: Response) {
    try {
      const { modelIds, startDate, endDate } = req.query;

      let modelIdList: number[] = [];
      if (modelIds) {
        modelIdList = String(modelIds)
          .split(',')
          .map((id) => parseInt(id, 10))
          .filter((id) => Number.isFinite(id));
      } else {
        const active = await AIModel.findAll({ where: { isActive: true }, attributes: ['id'] });
        modelIdList = active.map((m) => m.id);
      }

      if (modelIdList.length === 0) {
        return res.json({ code: 0, data: {}, message: 'success' });
      }

      const where: any = { modelId: { [Op.in]: modelIdList } };
      if (startDate || endDate) {
        where.date = {};
        if (startDate) where.date[Op.gte] = String(startDate);
        if (endDate) where.date[Op.lte] = String(endDate);
      }

      const accounts = await Account.findAll({
        where,
        include: [
          {
            model: AIModel,
            as: 'model',
            attributes: ['id', 'name', 'algorithm', 'color']
          }
        ],
        order: [
          ['date', 'ASC'],
          ['modelId', 'ASC']
        ]
      });

      const groupedData: Record<number, any[]> = {};
      for (const account of accounts) {
        if (!groupedData[account.modelId]) {
          groupedData[account.modelId] = [];
        }
        const m = (account as any).model;
        groupedData[account.modelId].push({
          date: String(account.date),
          nav: parseFloat(Number(account.nav).toFixed(4)),
          totalAssets: parseFloat(Number(account.totalAssets).toFixed(2)),
          modelName: m?.name || `Model #${account.modelId}`,
          color: m?.color || '#2563eb'
        });
      }

      res.json({ code: 0, data: groupedData, message: 'success' });
    } catch (error) {
      logger.error('获取对比数据失败:', error);
      res.status(500).json({ code: -1, message: '获取对比数据失败' });
    }
  }

  /**
   * 获取账户当前状态
   * GET /api/accounts/:modelId/current
   */
  async getCurrentAccount(req: Request, res: Response) {
    try {
      const { modelId } = req.params;
      const latestAccount = await Account.findOne({
        where: { modelId: Number(modelId) },
        order: [['date', 'DESC']],
        include: [{ model: AIModel, as: 'model', attributes: ['id', 'name', 'color', 'initialCapital'] }]
      });

      if (!latestAccount) {
        return res.status(404).json({ code: -1, message: '账户数据不存在' });
      }

      res.json({
        code: 0,
        data: {
          ...latestAccount.toJSON(),
          nav: Number(latestAccount.nav),
          navChange: Number(latestAccount.navChange),
          navChangePercent: Number(latestAccount.navChangePercent),
          totalAssets: Number(latestAccount.totalAssets),
          cash: Number(latestAccount.cash),
          positions: Number(latestAccount.positions)
        },
        message: 'success'
      });
    } catch (error) {
      logger.error('获取账户状态失败:', error);
      res.status(500).json({ code: -1, message: '获取账户状态失败' });
    }
  }
}

export default new AccountController();
