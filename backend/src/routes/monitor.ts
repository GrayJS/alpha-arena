import { Router, Request, Response } from 'express';
import marketMonitor from '../services/marketMonitor';
import logger from '../utils/logger';

const router = Router();

/**
 * 获取盘中监听与触发引擎实时状态
 * GET /api/monitor/status
 */
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const status = await marketMonitor.getStatus();
    res.json({ code: 0, data: status, message: 'success' });
  } catch (error) {
    logger.error('获取监听状态失败:', error);
    res.status(500).json({ code: -1, message: '获取监听状态失败' });
  }
});

/**
 * 暂停 / 恢复盘中自动监听
 * POST /api/monitor/toggle
 */
router.post('/toggle', async (req: Request, res: Response) => {
  try {
    const { enabled } = req.body || {};
    const status = await marketMonitor.toggleEnabled(
      enabled !== undefined ? Boolean(enabled) : undefined
    );
    res.json({
      code: 0,
      data: status,
      message: status.monitorEnabled ? '盘中自动监听已开启' : '盘中自动监听已暂停'
    });
  } catch (error) {
    logger.error('切换监听状态失败:', error);
    res.status(500).json({ code: -1, message: '切换监听状态失败' });
  }
});

/**
 * 立即执行一次实时行情拉取与异动扫描（不限于开盘时间）
 * POST /api/monitor/poll-now
 */
router.post('/poll-now', async (req: Request, res: Response) => {
  try {
    const allowTrigger = req.body?.allowTrigger !== false;
    const status = await marketMonitor.pollOnce(true, allowTrigger);
    res.json({
      code: 0,
      data: status,
      message:
        status.activeAlerts.length > 0
          ? `已刷新实时行情，发现 ${status.activeAlerts.length} 条异动告警`
          : `已刷新 ${status.watchedQuotes.length} 只标的最新实时行情，暂无异动告警`
    });
  } catch (error) {
    logger.error('手动监听轮询失败:', error);
    res.status(500).json({ code: -1, message: '刷新实时行情失败' });
  }
});

/**
 * SSE 实时推送流（行情刷新、异动告警、自动回合完成即时推送前端）
 * GET /api/monitor/stream
 */
router.get('/stream', async (req: Request, res: Response) => {
  await marketMonitor.registerSSEClient(req, res);
});

export default router;
