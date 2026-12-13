import { Router, Request, Response } from 'express';
import { runHistoricalBacktest } from '../services/backtestEngine';
import logger from '../utils/logger';

const router = Router();

/**
 * 运行多模型历史回测并返回逐日回放帧数据
 * POST /api/backtest/run
 */
router.post('/run', async (req: Request, res: Response) => {
  try {
    const { modelIds, startDate, endDate, initialCapital, stockCodes } = req.body || {};
    const result = await runHistoricalBacktest({
      modelIds: Array.isArray(modelIds) ? modelIds.map(Number) : undefined,
      startDate: startDate ? String(startDate) : undefined,
      endDate: endDate ? String(endDate) : undefined,
      initialCapital: initialCapital ? Number(initialCapital) : undefined,
      stockCodes: Array.isArray(stockCodes) ? stockCodes : undefined
    });

    res.json({ code: 0, data: result, message: 'success' });
  } catch (error) {
    logger.error('运行历史回测失败:', error);
    res.status(400).json({
      code: -1,
      message: error instanceof Error ? error.message : '回测运行失败'
    });
  }
});

export default router;
