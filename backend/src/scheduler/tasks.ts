/**
 * 默认自动任务与盘中实时监听调度入口
 * - 默认开启「盘中自动监听 + 定时/异动双触发引擎」（marketMonitor）
 * - 交易日 15:10 自动收盘同步真实日线 K 线入库
 * - 交易日 15:30 自动收盘全量盯市结算当日净值
 * （如需完全关闭自动监听，可在环境变量中设置 DISABLE_AUTO_MONITOR=true 或在前端页面一键暂停）
 */

import cron from 'node-cron';
import logger from '../utils/logger';
import { syncMarketData, A_SHARE_UNIVERSE } from '../services/dataSource';
import { markAllModelsToMarket } from '../services/tradingEngine';
import marketMonitor from '../services/marketMonitor';

const MONITORED_STOCKS = A_SHARE_UNIVERSE.map((s) => s.code);

export const scheduleMarketDataSync = () => {
  cron.schedule(
    '10 15 * * 1-5',
    async () => {
      logger.info('收盘定时任务：开始同步当日真实 A 股/ETF 收盘日线');
      try {
        const count = await syncMarketData(MONITORED_STOCKS, 5);
        logger.info(`收盘日线同步完成，新增 ${count} 条数据`);
      } catch (error) {
        logger.error('收盘日线同步失败:', error);
      }
    },
    { scheduled: true, timezone: 'Asia/Shanghai' }
  );
};

export const scheduleProfitCalculation = () => {
  cron.schedule(
    '30 15 * * 1-5',
    async () => {
      logger.info('收盘定时任务：执行全模型收盘盯市净值结算');
      try {
        await markAllModelsToMarket();
      } catch (error) {
        logger.error('收盘盯市结算失败:', error);
      }
    },
    { scheduled: true, timezone: 'Asia/Shanghai' }
  );
};

export const initializeScheduler = () => {
  if (process.env.DISABLE_AUTO_MONITOR === 'true') {
    logger.info('检测到 DISABLE_AUTO_MONITOR=true，已跳过自动监听启动');
    return;
  }

  // 默认启动盘中实时行情监听与可配置定时/异动决策引擎
  marketMonitor.start().catch((err) => {
    logger.error('启动盘中监听引擎失败:', err);
  });

  // 同时启用收盘行情同步与收盘盯市结算
  scheduleMarketDataSync();
  scheduleProfitCalculation();
  logger.info('盘中自动监听（默认开启）+ 收盘同步/结算定时任务已初始化');
};
