import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { sequelize, Trade, AIModel } from '../models';
import { calculateAShareFees, calculateProfitFactor, calculateWinRate } from '../services/tradeCalculator';
import logger from '../utils/logger';

function formatTrade(t: Trade) {
  const m = (t as any).model;
  return {
    id: t.id,
    modelId: t.modelId,
    modelName: m?.name || `Model #${t.modelId}`,
    modelColor: m?.color || '#2563eb',
    algorithm: m?.algorithm,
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
    pnlPercent: t.pnlPercent !== null && t.pnlPercent !== undefined ? Number(t.pnlPercent) : null,
    holdingDays: t.holdingDays || null,
    decisionLogId: t.decisionLogId || null,
    reason: t.reason || null,
    date: String(t.date),
    createdAt: t.createdAt
  };
}

/**
 * 交易记录控制器
 */
class TradeController {
  async getTrades(req: Request, res: Response) {
    try {
      const {
        modelId,
        stockCode,
        action,
        startDate,
        endDate,
        page = 1,
        pageSize = 20
      } = req.query;

      const where: any = {};
      if (modelId) where.modelId = Number(modelId);
      if (stockCode) {
        const likeOp = sequelize.getDialect() === 'postgres' ? Op.iLike : Op.like;
        where[Op.or] = [
          { stockCode: { [likeOp]: `%${String(stockCode).trim()}%` } },
          { stockName: { [likeOp]: `%${String(stockCode).trim()}%` } }
        ];
      }
      if (action && action !== 'all') where.action = String(action);
      if (startDate || endDate) {
        where.date = {};
        if (startDate) where.date[Op.gte] = String(startDate);
        if (endDate) where.date[Op.lte] = String(endDate);
      }

      const limit = Math.min(200, Math.max(1, Number(pageSize) || 20));
      const offset = (Math.max(1, Number(page) || 1) - 1) * limit;

      const { count, rows } = await Trade.findAndCountAll({
        where,
        include: [
          {
            model: AIModel,
            as: 'model',
            attributes: ['id', 'name', 'algorithm', 'color']
          }
        ],
        limit,
        offset,
        order: [
          ['date', 'DESC'],
          ['id', 'DESC']
        ]
      });

      res.json({
        code: 0,
        data: {
          list: rows.map(formatTrade),
          total: count,
          page: Number(page),
          pageSize: limit,
          totalPages: Math.ceil(count / limit)
        },
        message: 'success'
      });
    } catch (error) {
      logger.error('获取交易记录失败:', error);
      res.status(500).json({ code: -1, message: '获取交易记录失败' });
    }
  }

  async getTradeById(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const trade = await Trade.findByPk(id, {
        include: [{ model: AIModel, as: 'model', attributes: ['id', 'name', 'algorithm', 'color'] }]
      });

      if (!trade) {
        return res.status(404).json({ code: -1, message: '交易记录不存在' });
      }

      res.json({ code: 0, data: formatTrade(trade), message: 'success' });
    } catch (error) {
      logger.error('获取交易详情失败:', error);
      res.status(500).json({ code: -1, message: '获取交易详情失败' });
    }
  }

  async createTrade(req: Request, res: Response) {
    try {
      const { modelId, stockCode, stockName, action, price, volume, date, reason } = req.body || {};

      if (!modelId || !stockCode || !stockName || !action || !price || !volume || !date) {
        return res.status(400).json({ code: -1, message: '交易信息不完整' });
      }
      if (!['buy', 'sell'].includes(action)) {
        return res.status(400).json({ code: -1, message: '无效的操作类型' });
      }

      const amount = parseFloat((Number(price) * Number(volume)).toFixed(2));
      const fees = calculateAShareFees(action, amount);

      const trade = await Trade.create({
        modelId: Number(modelId),
        stockCode: String(stockCode),
        stockName: String(stockName),
        action,
        price: Number(price),
        volume: Number(volume),
        amount,
        commission: fees.commission,
        stampTax: fees.stampTax,
        totalFee: fees.totalFee,
        reason,
        date
      });

      res.status(201).json({ code: 0, data: formatTrade(trade), message: 'success' });
    } catch (error) {
      logger.error('创建交易记录失败:', error);
      res.status(500).json({ code: -1, message: '创建交易记录失败' });
    }
  }

  async getTradeStats(req: Request, res: Response) {
    try {
      const { modelId } = req.params;
      const trades = await Trade.findAll({
        where: { modelId: Number(modelId) },
        order: [['date', 'ASC']]
      });

      const totalTrades = trades.length;
      const buyTrades = trades.filter((t) => t.action === 'buy').length;
      const sellTrades = trades.filter((t) => t.action === 'sell');
      const totalPnL = sellTrades.reduce((sum, t) => sum + Number(t.pnl || 0), 0);
      const totalFees = trades.reduce((sum, t) => sum + Number(t.totalFee || 0), 0);
      const winningTrades = sellTrades.filter((t) => Number(t.pnl || 0) > 0).length;
      const losingTrades = sellTrades.filter((t) => Number(t.pnl || 0) < 0).length;
      const winRate = calculateWinRate(trades);
      const profitFactor = calculateProfitFactor(trades);

      res.json({
        code: 0,
        data: {
          totalTrades,
          buyTrades,
          sellTrades: sellTrades.length,
          totalPnL: parseFloat(totalPnL.toFixed(2)),
          totalFees: parseFloat(totalFees.toFixed(2)),
          winningTrades,
          losingTrades,
          winRate: `${winRate.toFixed(1)}%`,
          winRateNum: parseFloat(winRate.toFixed(1)),
          profitFactor: parseFloat(profitFactor.toFixed(2)),
          averagePnL:
            sellTrades.length > 0 ? parseFloat((totalPnL / sellTrades.length).toFixed(2)) : 0
        },
        message: 'success'
      });
    } catch (error) {
      logger.error('获取交易统计失败:', error);
      res.status(500).json({ code: -1, message: '获取交易统计失败' });
    }
  }
}

export default new TradeController();
