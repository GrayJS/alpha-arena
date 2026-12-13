import { useEffect, useRef, useState } from 'react';
import { Button, Popover, Tag, Tooltip, message } from 'antd';
import {
  PauseCircleOutlined,
  PlayCircleOutlined,
  RadarChartOutlined,
  BellOutlined,
  SettingOutlined,
  SyncOutlined
} from '@ant-design/icons';
import { getMonitorStatus, pollMonitorNow, toggleMonitor } from '../services/arenaService';
import type { MonitorStatus, TriggerMode } from '../types/arena';

interface MonitorStatusBarProps {
  onLiveDataRefresh: () => void;
  onOpenSettings: () => void;
}

function getTriggerSummary(
  mode: TriggerMode,
  intervalMin: number,
  alertPct: number,
  stopTake: boolean
): string {
  switch (mode) {
    case 'hybrid':
      return `定时(每${intervalMin}分) + 异动(±${alertPct}%${stopTake ? '/止盈损' : ''})`;
    case 'interval':
      return `仅定时(每${intervalMin}分)`;
    case 'alert':
      return `仅异动(±${alertPct}%${stopTake ? '/止盈损' : ''})`;
    default:
      return '仅监听行情（AI手动触发）';
  }
}

function formatCountdown(isoTarget: string | null, nowMs: number): string | null {
  if (!isoTarget) return null;
  const diffSec = Math.max(0, Math.floor((new Date(isoTarget).getTime() - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function MonitorStatusBar({
  onLiveDataRefresh,
  onOpenSettings
}: MonitorStatusBarProps) {
  const [status, setStatus] = useState<MonitorStatus | null>(null);
  const [toggling, setToggling] = useState(false);
  const [polling, setPolling] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const refreshRef = useRef(onLiveDataRefresh);
  refreshRef.current = onLiveDataRefresh;

  useEffect(() => {
    const tickClock = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tickClock);
  }, []);

  useEffect(() => {
    let active = true;

    getMonitorStatus()
      .then((s) => {
        if (active) setStatus(s);
      })
      .catch(() => {
        // ignore initial error
      });

    // 建立 SSE 实时推送通道：行情刷新、异动告警与自动回合完成即时推送前端
    const es = new EventSource('/api/monitor/stream');

    const handleStatusEvent = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed.status && active) setStatus(parsed.status);
      } catch {
        // ignore parse error
      }
    };

    es.addEventListener('connected', handleStatusEvent);
    es.addEventListener('heartbeat', handleStatusEvent);
    es.addEventListener('config', handleStatusEvent);
    es.addEventListener('poll', (ev: MessageEvent) => {
      handleStatusEvent(ev);
      refreshRef.current();
    });
    es.addEventListener('alert', (ev: MessageEvent) => {
      handleStatusEvent(ev);
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed.event?.message) {
          message.warning(parsed.event.message, 4);
        }
      } catch {
        // ignore
      }
    });
    es.addEventListener('round_start', handleStatusEvent);
    es.addEventListener('round_done', (ev: MessageEvent) => {
      handleStatusEvent(ev);
      refreshRef.current();
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed.event?.message) {
          message.success(parsed.event.message, 4);
        }
      } catch {
        // ignore
      }
    });

    return () => {
      active = false;
      es.close();
    };
  }, []);

  const handleToggle = async () => {
    try {
      setToggling(true);
      const res = await toggleMonitor();
      setStatus(res.data);
      message.success(res.message);
    } catch (err: any) {
      message.error(err?.message || '切换监听状态失败');
    } finally {
      setToggling(false);
    }
  };

  const handlePollNow = async () => {
    try {
      setPolling(true);
      const res = await pollMonitorNow(true);
      setStatus(res.data);
      refreshRef.current();
      message.success(res.message);
    } catch (err: any) {
      message.error(err?.message || '实时扫盘失败');
    } finally {
      setPolling(false);
    }
  };

  if (!status || !status.config) return null;

  const { session, config } = status;
  const countdown = formatCountdown(status.nextDecisionAt, nowMs);
  const dotColor = !status.monitorEnabled
    ? '#94a3b8'
    : status.activeNow
      ? '#12b76a'
      : '#2563eb';
  const stateLabel = !status.monitorEnabled
    ? '监听已暂停'
    : status.isRunningRound
      ? 'AI 自动研判中...'
      : status.activeNow
        ? `盘中监听中 (每${config.monitorIntervalSec}s)`
        : '休市待机 · 开盘自动启动';

  const eventsPopover = (
    <div style={{ width: 380, maxHeight: 340, overflowY: 'auto' }} className="terminal-scroll">
      <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 8, display: 'flex', justifyContent: 'space-between' }}>
        <span>盘中实时监听与触发日志</span>
        <span className="mono-num" style={{ color: '#64748b', fontWeight: 500 }}>
          已轮询 {status.totalPolls} 次 · 自动回合 {status.totalAutoRounds} 轮
        </span>
      </div>
      {status.recentEvents.length === 0 ? (
        <div style={{ color: '#94a3b8', fontSize: 12 }}>暂无日志</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {status.recentEvents.map((e) => (
            <div
              key={e.id}
              style={{
                fontSize: 12,
                padding: '6px 8px',
                borderRadius: 5,
                background:
                  e.type === 'alert'
                    ? '#fef2f2'
                    : e.type === 'round_done'
                      ? '#ecfdf3'
                      : '#f8fafc',
                border: '1px solid #e2e8f0'
              }}
            >
              <div style={{ color: '#0f172a', lineHeight: 1.45 }}>{e.message}</div>
              <div className="mono-num" style={{ fontSize: 10.5, color: '#64748b', marginTop: 2 }}>
                {new Date(e.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="monitor-bar terminal-panel">
      <div className="monitor-bar-left">
        <span className="monitor-status-pill">
          <span
            className={`monitor-dot ${status.activeNow ? 'pulsing' : ''}`}
            style={{ background: dotColor }}
          />
          <strong>{stateLabel}</strong>
        </span>

        <Tag
          color={session.isTradingSession ? 'green' : 'default'}
          style={{ margin: 0, fontWeight: 600 }}
        >
          {session.sessionLabel} · <span className="mono-num">{session.shanghaiTime}</span>
        </Tag>

        <span className="monitor-rule-text">
          <RadarChartOutlined /> 触发规则：
          <strong>
            {getTriggerSummary(
              config.triggerMode,
              config.decisionIntervalMin,
              config.alertPriceChangePct,
              config.alertTriggerOnStopTake
            )}
          </strong>
          {!config.tradingHoursOnly && (
            <Tag color="orange" style={{ margin: '0 0 0 6px', fontSize: 10 }}>
              全天候测试中
            </Tag>
          )}
        </span>

        {countdown && (
          <span className="mono-num monitor-countdown">
            下次定时研判 {countdown}
          </span>
        )}
      </div>

      <div className="monitor-bar-right">
        <Popover content={eventsPopover} trigger="click" placement="bottomRight">
          <Button size="small" icon={<BellOutlined />} style={{ height: 28 }}>
            监听日志
            {status.activeAlerts.length > 0 && (
              <Tag color="red" style={{ margin: '0 0 0 5px', fontSize: 10, padding: '0 4px' }}>
                {status.activeAlerts.length}
              </Tag>
            )}
          </Button>
        </Popover>

        <Tooltip title="立即拉取免费实时行情并扫描价格/止盈止损异动">
          <Button
            size="small"
            icon={<SyncOutlined spin={polling || status.isPolling} />}
            loading={polling}
            onClick={handlePollNow}
            style={{ height: 28 }}
          >
            立即扫盘
          </Button>
        </Tooltip>

        <Button
          size="small"
          icon={status.monitorEnabled ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
          loading={toggling}
          onClick={handleToggle}
          style={{ height: 28 }}
        >
          {status.monitorEnabled ? '暂停监听' : '开启监听'}
        </Button>

        <Button
          size="small"
          icon={<SettingOutlined />}
          onClick={onOpenSettings}
          style={{ height: 28, fontWeight: 600 }}
        >
          频率与异动设置
        </Button>
      </div>
    </div>
  );
}
