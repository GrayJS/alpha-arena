import { Router, Request, Response } from 'express';
import {
  getAllMarketIndices,
  getLatestStockQuotes,
  getBenchmarkSeries,
  syncMarketData,
  A_SHARE_UNIVERSE
} from '../services/dataSource';
import logger from '../utils/logger';

const router = Router();

/**
 * 获取主要市场指数（上证、深证、创业板、沪深300）
 * GET /api/markets/indices
 */
router.get('/indices', async (req: Request, res: Response) => {
  try {
    const data = await getAllMarketIndices();
    res.json({ code: 0, data, message: 'success' });
  } catch (error) {
    logger.error('获取指数数据失败:', error);
    res.status(500).json({
      code: -1,
      message: '获取指数数据失败',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * 获取竞技股票池最新行情
 * GET /api/markets/stocks
 */
router.get('/stocks', async (req: Request, res: Response) => {
  try {
    const quotes = await getLatestStockQuotes();
    const data = quotes.length > 0
      ? quotes
      : A_SHARE_UNIVERSE.map((s) => ({
          stockCode: s.code,
          stockName: s.name,
          sector: s.sector,
          close: s.basePrice,
          open: s.basePrice,
          high: s.basePrice,
          low: s.basePrice,
          volume: 0,
          amount: 0,
          change: 0,
          changePercent: 0,
          date: new Date().toISOString().split('T')[0]
        }));

    res.json({ code: 0, data, message: 'success' });
  } catch (error) {
    logger.error('获取股票池行情失败:', error);
    res.status(500).json({
      code: -1,
      message: '获取股票池行情失败',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * 获取基准指数净值序列（上证指数 Buy & Hold 参照）
 * GET /api/markets/benchmark
 */
router.get('/benchmark', async (req: Request, res: Response) => {
  try {
    const { startDate, endDate } = req.query;
    const series = await getBenchmarkSeries(
      startDate ? String(startDate) : undefined,
      endDate ? String(endDate) : undefined
    );
    res.json({ code: 0, data: series, message: 'success' });
  } catch (error) {
    logger.error('获取基准序列失败:', error);
    res.status(500).json({
      code: -1,
      message: '获取基准序列失败',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

/**
 * 手动触发市场行情同步（Tushare）
 * POST /api/markets/sync
 */
router.post('/sync', async (req: Request, res: Response) => {
  try {
    const { stockCodes, lookbackDays = 7 } = req.body || {};
    const count = await syncMarketData(
      Array.isArray(stockCodes) && stockCodes.length > 0 ? stockCodes : undefined,
      Number(lookbackDays) || 7
    );
    res.json({
      code: 0,
      data: { syncedCount: count },
      message: count > 0 ? `成功同步 ${count} 条行情数据` : '未新增行情数据（可能未配置 Tushare Token 或已是最新）'
    });
  } catch (error) {
    logger.error('手动同步行情失败:', error);
    res.status(500).json({
      code: -1,
      message: '同步行情失败',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

export default router;
