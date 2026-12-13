/**
 * 盘中自动行情监听与可配置 AI 决策触发引擎（默认自动启动）
 * - 默认开启，严格识别 A 股北京时间交易时段（09:30-11:30 / 13:00-15:00）
 * - 免费拉取实时行情并刷新全模型持仓浮盈亏（不消耗任何 LLM Token）
 * - 支持四种前端热切换触发模式：
 *   1. hybrid（默认）：定时周期 + 价格/止盈止损异动双触发
 *   2. interval：仅按固定分钟周期定时触发
 *   3. alert：仅在价格波动超阈值或持仓触及止盈/止损线时唤醒模型（最省 Token）
 *   4. manual：仅监听刷新行情与浮盈亏，AI 决策由用户手动触发
 * - 内置 SSE（Server-Sent Events）实时向前端推送最新状态、异动告警与自动回合结果
 */

import { Request, Response } from 'express';
import { AIModel, Position } from '../models';
import {
  fetchRealtimeQuotesForCodes,
  getAllMarketIndices,
  type IndexQuote
} from './dataSource';
import { getActiveStrategy, updateActiveStrategy, type UnifiedStrategyDTO } from './strategyService';
import { runArenaRound } from './tradingEngine';
import logger from '../utils/logger';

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

/**
 * 精准计算当前北京时间与 A 股开盘交易时段状态
 */
export function getAShareSessionState(now: Date = new Date()): AShareSessionInfo {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false
  }).formatToParts(now);

  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const hour = parseInt(getPart('hour'), 10) % 24;
  const minute = parseInt(getPart('minute'), 10);
  const second = getPart('second');
  const weekday = getPart('weekday');

  const shanghaiDate = `${year}-${month}-${day}`;
  const shanghaiTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${second}`;
  const mins = hour * 60 + minute;

  if (weekday === 'Sat' || weekday === 'Sun') {
    return {
      isTradingSession: false,
      sessionCode: 'weekend',
      sessionLabel: '周末休市',
      shanghaiTime,
      shanghaiDate
    };
  }

  if (mins >= 9 * 60 + 30 && mins <= 11 * 60 + 30) {
    return {
      isTradingSession: true,
      sessionCode: 'morning',
      sessionLabel: '早盘交易中',
      shanghaiTime,
      shanghaiDate
    };
  }

  if (mins >= 13 * 60 && mins <= 15 * 60) {
    return {
      isTradingSession: true,
      sessionCode: 'afternoon',
      sessionLabel: '午盘交易中',
      shanghaiTime,
      shanghaiDate
    };
  }

  if (mins > 11 * 60 + 30 && mins < 13 * 60) {
    return {
      isTradingSession: false,
      sessionCode: 'lunch_break',
      sessionLabel: '午间休市',
      shanghaiTime,
      shanghaiDate
    };
  }

  if (mins >= 9 * 60 + 15 && mins < 9 * 60 + 30) {
    return {
      isTradingSession: false,
      sessionCode: 'pre_open',
      sessionLabel: '盘前集合竞价',
      shanghaiTime,
      shanghaiDate
    };
  }

  return {
    isTradingSession: false,
    sessionCode: 'after_close',
    sessionLabel: mins < 9 * 60 + 15 ? '未开盘' : '已收盘',
    shanghaiTime,
    shanghaiDate
  };
}

class MarketMonitorService {
  private started = false;
  private timer: NodeJS.Timeout | null = null;
  private isPolling = false;
  private isRunningRound = false;

  private lastPollAt: number | null = null;
  private lastDecisionAt: number | null = null;
  private lastAlertTriggerAt: number | null = null;
  private lastTriggerReason: string | null = null;
  private totalPolls = 0;
  private totalAutoRounds = 0;

  // 各标的基准价（用于计算相对上次检测/决策后的盘中异动幅度）
  private baselinePrices = new Map<string, number>();
  private latestWatchedQuotes: Array<{
    code: string;
    name: string;
    price: number;
    changePercent: number;
    deltaFromBaselinePct: number;
    date: string;
  }> = [];
  private latestIndices: Record<string, IndexQuote> = {};
  private activeAlerts: MonitorAlertItem[] = [];
  private events: MonitorEventItem[] = [];
  private sseClients = new Set<Response>();
  private cachedStrategy: UnifiedStrategyDTO | null = null;

  private pushEvent(type: MonitorEventItem['type'], message: string, meta?: Record<string, any>) {
    const evt: MonitorEventItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      message,
      timestamp: new Date().toISOString(),
      meta
    };
    this.events.unshift(evt);
    if (this.events.length > 50) this.events.length = 50;
    this.broadcastSSE(type, { event: evt, status: this.buildStatusSnapshot() });
  }

  private broadcastSSE(eventName: string, payload: any) {
    if (this.sseClients.size === 0) return;
    const dataStr = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of Array.from(this.sseClients)) {
      try {
        res.write(dataStr);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  /**
   * 启动默认后台盘中监听服务
   */
  async start() {
    if (this.started) return;
    this.started = true;
    this.cachedStrategy = await getActiveStrategy();
    const session = getAShareSessionState();

    logger.info(
      `盘中自动监听引擎已默认启动 | 监听=${this.cachedStrategy.monitorEnabled ? '开启' : '暂停'} | 间隔=${this.cachedStrategy.monitorIntervalSec}s | 触发模式=${this.cachedStrategy.triggerMode} | 当前时段=${session.sessionLabel}(${session.shanghaiTime})`
    );

    this.pushEvent(
      'config',
      `盘中监听引擎已就绪（${this.cachedStrategy.monitorEnabled ? '运行中' : '已暂停'} · 每 ${this.cachedStrategy.monitorIntervalSec} 秒 · ${this.getTriggerLabel(this.cachedStrategy)}）`
    );

    // 启动后先异步做一次轻量状态检查，并开始周期调度
    this.scheduleNextTick(2500);
  }

  stop() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.started = false;
  }

  /**
   * 策略或监听频率配置被前端修改后立即热重载
   */
  async reloadConfig() {
    this.cachedStrategy = await getActiveStrategy();
    this.pushEvent(
      'config',
      `监听与触发配置已热更新：${this.cachedStrategy.monitorEnabled ? '开启' : '暂停'} · 轮询 ${this.cachedStrategy.monitorIntervalSec}s · ${this.getTriggerLabel(this.cachedStrategy)}`
    );
    if (this.started) {
      this.scheduleNextTick(1500);
    }
    return this.getStatus();
  }

  async toggleEnabled(enabled?: boolean) {
    const current = await getActiveStrategy();
    const next = enabled !== undefined ? enabled : !current.monitorEnabled;
    this.cachedStrategy = await updateActiveStrategy({ monitorEnabled: next });
    this.pushEvent('config', next ? '盘中自动监听已恢复运行' : '盘中自动监听已手动暂停');
    if (this.started) {
      this.scheduleNextTick(next ? 1000 : 15000);
    }
    return this.getStatus();
  }

  private scheduleNextTick(delayMs?: number) {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.started) return;

    const intervalSec = this.cachedStrategy?.monitorIntervalSec || 30;
    const ms = delayMs !== undefined ? delayMs : Math.max(5000, intervalSec * 1000);

    this.timer = setTimeout(async () => {
      try {
        await this.tick(false);
      } catch (err) {
        logger.warn('盘中监听轮询异常:', err);
      } finally {
        if (this.started) {
          this.scheduleNextTick();
        }
      }
    }, ms);
  }

  private getTriggerLabel(s: UnifiedStrategyDTO): string {
    switch (s.triggerMode) {
      case 'hybrid':
        return `定时(${s.decisionIntervalMin}分)+异动(±${s.alertPriceChangePct}%)`;
      case 'interval':
        return `定时周期(每${s.decisionIntervalMin}分)`;
      case 'alert':
        return `仅异动触发(±${s.alertPriceChangePct}%)`;
      default:
        return '仅监听行情(AI手动)';
    }
  }

  /**
   * 执行单次行情监听与异动扫描（forceManual=true 时忽略休市限制用于立即拉取验证）
   */
  async pollOnce(forceManual: boolean = true, allowTriggerDecision: boolean = true) {
    return this.tick(forceManual, allowTriggerDecision);
  }

  private async tick(forceManual: boolean, allowTriggerDecision: boolean = true) {
    if (this.isPolling) return this.getStatus();
    this.isPolling = true;

    try {
      const strategy = await getActiveStrategy();
      this.cachedStrategy = strategy;
      const session = getAShareSessionState();

      if (!forceManual && !strategy.monitorEnabled) {
        return this.getStatus();
      }

      if (!forceManual && strategy.tradingHoursOnly && !session.isTradingSession) {
        // 休市期间不刷行情、不触发决策，仅广播心跳保持倒计时与时钟新鲜
        this.broadcastSSE('heartbeat', { status: this.buildStatusSnapshot() });
        return this.getStatus();
      }

      // 1. 拉取最新真实指数 + 监控标的/持仓标的实时价格（免费腾讯源）
      const activeModels = await AIModel.findAll({ where: { isActive: true } });
      const openPositions = await Position.findAll({
        where: { modelId: activeModels.map((m) => m.id) }
      });
      const modelNameMap = new Map(activeModels.map((m) => [m.id, m.name]));

      const targetCodes =
        strategy.selectionMode === 'fixed' ? strategy.fixedSymbols : strategy.stockPool;
      const allCodes = Array.from(
        new Set([...targetCodes, ...openPositions.map((p) => p.stockCode)])
      );

      const [indices, liveMap] = await Promise.all([
        getAllMarketIndices(),
        fetchRealtimeQuotesForCodes(allCodes)
      ]);

      this.latestIndices = indices;
      this.lastPollAt = Date.now();
      this.totalPolls++;

      // 2. 更新持仓实时浮盈亏（无需等待收盘，实时盯市展示）
      for (const pos of openPositions) {
        const q = liveMap.get(pos.stockCode);
        if (!q || q.close <= 0) continue;
        const vol = Number(pos.volume);
        const avgCost = Number(pos.avgCost);
        const mv = vol * q.close;
        const upnl = (q.close - avgCost) * vol;
        const upnlPct = avgCost > 0 ? ((q.close - avgCost) / avgCost) * 100 : 0;
        if (Number(pos.currentPrice) !== q.close) {
          await pos.update({
            currentPrice: q.close,
            marketValue: parseFloat(mv.toFixed(2)),
            unrealizedPnl: parseFloat(upnl.toFixed(2)),
            unrealizedPnlPercent: parseFloat(upnlPct.toFixed(4))
          });
        }
      }

      // 3. 异动告警扫描（涨跌幅异动 + 持仓止盈/止损异动）
      const alerts: MonitorAlertItem[] = [];
      const watchedQuotes: typeof this.latestWatchedQuotes = [];
      const nowIso = new Date().toISOString();

      for (const code of targetCodes) {
        const q = liveMap.get(code);
        if (!q || q.close <= 0) continue;

        const prevBase = this.baselinePrices.get(code);
        if (prevBase === undefined) {
          this.baselinePrices.set(code, q.close);
        }
        const baseline = prevBase || q.close;
        const deltaFromBaselinePct =
          baseline > 0 ? parseFloat((((q.close - baseline) / baseline) * 100).toFixed(2)) : 0;

        watchedQuotes.push({
          code,
          name: q.stockName,
          price: q.close,
          changePercent: q.changePercent,
          deltaFromBaselinePct,
          date: q.date
        });

        // 触发条件 A：相对上次基准价短线波动超过阈值，或单日涨跌幅大幅异动超过阈值 1.5 倍（且基准价有变动）
        if (Math.abs(deltaFromBaselinePct) >= strategy.alertPriceChangePct) {
          alerts.push({
            id: `price-${code}-${Date.now()}`,
            type: deltaFromBaselinePct > 0 ? 'price_surge' : 'price_drop',
            stockCode: code,
            stockName: q.stockName,
            valuePct: deltaFromBaselinePct,
            detail: `${q.stockName}(${code}) 相对基准波动 ${deltaFromBaselinePct > 0 ? '+' : ''}${deltaFromBaselinePct}%（现价 ¥${q.close}）`,
            detectedAt: nowIso
          });
        }
      }

      // 触发条件 B：任一可卖持仓（满足 T+1）触及统一止损线或止盈线
      if (strategy.alertTriggerOnStopTake) {
        for (const pos of openPositions) {
          if (Number(pos.availableVolume) <= 0) continue;
          const q = liveMap.get(pos.stockCode);
          const currPrice = q?.close || Number(pos.currentPrice);
          const avgCost = Number(pos.avgCost);
          if (avgCost <= 0) continue;
          const pnlPct = parseFloat((((currPrice - avgCost) / avgCost) * 100).toFixed(2));
          const mName = modelNameMap.get(pos.modelId) || `Model#${pos.modelId}`;

          if (pnlPct <= strategy.stopLossPct) {
            alerts.push({
              id: `sl-${pos.modelId}-${pos.stockCode}-${Date.now()}`,
              type: 'stop_loss',
              stockCode: pos.stockCode,
              stockName: pos.stockName,
              valuePct: pnlPct,
              detail: `${mName} 持仓 ${pos.stockName}(${pos.stockCode}) 浮亏 ${pnlPct}% 触及统一止损线(${strategy.stopLossPct}%)`,
              detectedAt: nowIso
            });
          } else if (pnlPct >= strategy.takeProfitPct) {
            alerts.push({
              id: `tp-${pos.modelId}-${pos.stockCode}-${Date.now()}`,
              type: 'take_profit',
              stockCode: pos.stockCode,
              stockName: pos.stockName,
              valuePct: pnlPct,
              detail: `${mName} 持仓 ${pos.stockName}(${pos.stockCode}) 浮盈 +${pnlPct}% 触及统一止盈线(+${strategy.takeProfitPct}%)`,
              detectedAt: nowIso
            });
          }
        }
      }

      this.latestWatchedQuotes = watchedQuotes;
      this.activeAlerts = alerts;

      if (alerts.length > 0) {
        this.pushEvent('alert', `检测到 ${alerts.length} 条盘中异动：${alerts[0].detail}`, {
          alerts
        });
      } else {
        this.pushEvent(
          'poll',
          `已刷新 ${watchedQuotes.length} 只标的最新实时行情（${session.sessionLabel} ${session.shanghaiTime}）`
        );
      }

      // 4. 评估是否满足自动触发 AI 决策条件
      if (allowTriggerDecision && !this.isRunningRound && strategy.triggerMode !== 'manual') {
        const nowMs = Date.now();
        const intervalMs = strategy.decisionIntervalMin * 60 * 1000;
        const cooldownMs = strategy.alertCooldownMin * 60 * 1000;

        // 首次进入监听时初始化上次定时计时基准，避免每次重启后端立刻重复扣费
        if (this.lastDecisionAt === null && !forceManual) {
          this.lastDecisionAt = nowMs;
        }

        const shouldRunByInterval =
          (strategy.triggerMode === 'hybrid' || strategy.triggerMode === 'interval') &&
          this.lastDecisionAt !== null &&
          nowMs - this.lastDecisionAt >= intervalMs;

        const shouldRunByAlert =
          (strategy.triggerMode === 'hybrid' || strategy.triggerMode === 'alert') &&
          alerts.length > 0 &&
          (this.lastAlertTriggerAt === null || nowMs - this.lastAlertTriggerAt >= cooldownMs);

        if (shouldRunByAlert || shouldRunByInterval) {
          const reason = shouldRunByAlert
            ? `异动告警触发（${alerts[0].detail}）`
            : `定时周期触发（每 ${strategy.decisionIntervalMin} 分钟）`;

          await this.executeAutoRound(strategy, reason, shouldRunByAlert);
        }
      }

      return this.getStatus();
    } finally {
      this.isPolling = false;
    }
  }

  private async executeAutoRound(
    strategy: UnifiedStrategyDTO,
    reason: string,
    triggeredByAlert: boolean
  ) {
    if (this.isRunningRound) return;
    this.isRunningRound = true;
    this.lastTriggerReason = reason;
    this.pushEvent('round_start', `自动触发全模型实时研判：${reason}`);

    try {
      const summary = await runArenaRound({
        selectionMode: strategy.selectionMode,
        preferLLM: true,
        strictLLM: strategy.autoUseStrictLLM,
        fetchRealtime: false // 刚刚在 poll 中已经拉取了最新实时价
      });

      const nowMs = Date.now();
      this.lastDecisionAt = nowMs;
      if (triggeredByAlert) this.lastAlertTriggerAt = nowMs;
      this.totalAutoRounds++;

      // 刷新价格基准，防止同一波涨跌反复触发
      for (const q of this.latestWatchedQuotes) {
        this.baselinePrices.set(q.code, q.price);
      }

      this.pushEvent(
        'round_done',
        `自动回合完成（${reason}）：决策 ${summary.decisionsCreated} 条，成交 ${summary.tradesExecuted} 笔`,
        { summary }
      );
    } catch (err) {
      logger.error('自动触发 AI 决策回合失败:', err);
      this.pushEvent(
        'alert',
        `自动回合执行异常：${err instanceof Error ? err.message : '未知错误'}`
      );
    } finally {
      this.isRunningRound = false;
    }
  }

  /**
   * 外部手动触发回合完成后同步刷新时间戳与基准价
   */
  recordManualRoundCompleted(reason: string = '手动触发实时研判') {
    this.lastDecisionAt = Date.now();
    this.lastTriggerReason = reason;
    for (const q of this.latestWatchedQuotes) {
      this.baselinePrices.set(q.code, q.price);
    }
    this.pushEvent('round_done', `${reason}完成，页面数据已同步更新`);
  }

  private buildStatusSnapshot() {
    const s = this.cachedStrategy;
    const session = getAShareSessionState();
    const activeNow = Boolean(s?.monitorEnabled && (session.isTradingSession || !s?.tradingHoursOnly));
    const intervalMs = (s?.decisionIntervalMin || 30) * 60 * 1000;
    const nextDecisionAt =
      activeNow &&
      s &&
      (s.triggerMode === 'hybrid' || s.triggerMode === 'interval') &&
      this.lastDecisionAt
        ? new Date(this.lastDecisionAt + intervalMs).toISOString()
        : null;

    return {
      started: this.started,
      monitorEnabled: s?.monitorEnabled ?? true,
      activeNow,
      isPolling: this.isPolling,
      isRunningRound: this.isRunningRound,
      session,
      config: s
        ? {
            monitorIntervalSec: s.monitorIntervalSec,
            tradingHoursOnly: s.tradingHoursOnly,
            triggerMode: s.triggerMode,
            decisionIntervalMin: s.decisionIntervalMin,
            alertPriceChangePct: s.alertPriceChangePct,
            alertTriggerOnStopTake: s.alertTriggerOnStopTake,
            alertCooldownMin: s.alertCooldownMin,
            autoUseStrictLLM: s.autoUseStrictLLM,
            selectionMode: s.selectionMode
          }
        : null,
      lastPollAt: this.lastPollAt ? new Date(this.lastPollAt).toISOString() : null,
      lastDecisionAt: this.lastDecisionAt ? new Date(this.lastDecisionAt).toISOString() : null,
      nextDecisionAt,
      lastTriggerReason: this.lastTriggerReason,
      totalPolls: this.totalPolls,
      totalAutoRounds: this.totalAutoRounds,
      activeAlerts: this.activeAlerts,
      watchedQuotes: this.latestWatchedQuotes,
      recentEvents: this.events.slice(0, 20)
    };
  }

  async getStatus() {
    if (!this.cachedStrategy) {
      this.cachedStrategy = await getActiveStrategy();
    }
    return this.buildStatusSnapshot();
  }

  /**
   * 注册前端 SSE 实时连接
   */
  async registerSSEClient(req: Request, res: Response) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    this.sseClients.add(res);
    const snapshot = await this.getStatus();
    res.write(`event: connected\ndata: ${JSON.stringify({ status: snapshot })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(`event: heartbeat\ndata: ${JSON.stringify({ status: this.buildStatusSnapshot() })}\n\n`);
      } catch {
        clearInterval(keepAlive);
        this.sseClients.delete(res);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      this.sseClients.delete(res);
    });
  }
}

export default new MarketMonitorService();
