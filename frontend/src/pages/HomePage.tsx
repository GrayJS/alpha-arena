import { useCallback, useEffect, useState } from 'react';
import { Spin, Alert, Button, Tag, Tooltip, Switch, message } from 'antd';
import {
  RightOutlined,
  SettingOutlined,
  AimOutlined,
  CompassOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import MarketIndices from '../components/MarketIndices';
import NavChart, { type ChartMode, type TimeRange } from '../components/NavChart';
import LiveFeedPanel from '../components/LiveFeedPanel';
import StrategyConfigDrawer from '../components/StrategyConfigDrawer';
import DecisionComparisonMatrix from '../components/DecisionComparisonMatrix';
import MonitorStatusBar from '../components/MonitorStatusBar';
import {
  getArenaOverview,
  triggerArenaRound,
  updateUnifiedStrategy
} from '../services/arenaService';
import type { ArenaOverview, SelectionMode } from '../types/arena';
import {
  formatCNY,
  formatSignedPct,
  getPnLColor,
  getProviderLabel
} from '../utils/format';
import './HomePage.css';

function HomePage() {
  const navigate = useNavigate();
  const [range, setRange] = useState<TimeRange>('all');
  const [mode, setMode] = useState<ChartMode>('assets');
  const [overview, setOverview] = useState<ArenaOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningRound, setRunningRound] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [strictLLM, setStrictLLM] = useState(false);
  const [strategyDrawerOpen, setStrategyDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusedModelId, setFocusedModelId] = useState<number | null>(null);
  const [feedModelFilter, setFeedModelFilter] = useState<number | 'all'>('all');

  const fetchOverview = useCallback(
    async (targetRange: TimeRange = range, silent = false) => {
      try {
        if (!silent) setLoading(true);
        setError(null);
        const data = await getArenaOverview(targetRange);
        setOverview(data);
      } catch (err: any) {
        console.error('加载竞技场数据失败:', err);
        setError(err?.message || '无法连接到后端服务，请确认后端服务已启动');
      } finally {
        setLoading(false);
      }
    },
    [range]
  );

  useEffect(() => {
    fetchOverview(range);
  }, [range, fetchOverview]);

  const handleQuickModeSwitch = async (nextMode: SelectionMode) => {
    if (!overview || overview.strategy.selectionMode === nextMode) return;
    try {
      setSwitchingMode(true);
      await updateUnifiedStrategy({ selectionMode: nextMode });
      message.success(
        nextMode === 'fixed'
          ? '已切换为「模式一：指定标的一致交易」'
          : '已切换为「模式二：给定范围自主选股」'
      );
      await fetchOverview(range, true);
    } catch (err: any) {
      message.error(err?.message || '切换模式失败');
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleRunRound = async () => {
    try {
      setRunningRound(true);
      const res = await triggerArenaRound({
        selectionMode: overview?.strategy.selectionMode,
        preferLLM: true,
        strictLLM,
        fetchRealtime: true
      });
      message.success(res.message || '新一轮实时 AI 交易已完成');
      await fetchOverview(range, true);
    } catch (err: any) {
      message.error(err?.message || '触发实时 AI 回合失败');
    } finally {
      setRunningRound(false);
    }
  };

  const handleCardClick = (modelId: number) => {
    setFocusedModelId((prev) => {
      const next = prev === modelId ? null : modelId;
      setFeedModelFilter(next ?? 'all');
      return next;
    });
  };

  if (loading && !overview) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: 460
        }}
      >
        <Spin size="large" />
        <span style={{ color: '#64748b', fontSize: 13 }}>正在加载真实 A 股行情与竞技场数据...</span>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <Alert
        message="竞技场数据加载失败"
        description={error}
        type="error"
        showIcon
        style={{ maxWidth: 720, margin: '48px auto' }}
      />
    );
  }

  if (!overview) return null;

  const { strategy } = overview;

  return (
    <div className="arena-home">
      {/* 顶部真实 A 股指数 Ticker + 领跑/垫底速览 + 触发实时交易 */}
      <MarketIndices
        indices={overview.indices}
        highest={overview.highlights.highest}
        lowest={overview.highlights.lowest}
        latestDate={overview.latestDate}
        runningRound={runningRound}
        onRunRound={handleRunRound}
        onRefresh={() => fetchOverview(range, true)}
      />

      {/* 默认开启的盘中实时监听状态条（SSE 自动刷新 + 定时/异动状态 + 监听日志） */}
      <MonitorStatusBar
        onLiveDataRefresh={() => fetchOverview(range, true)}
        onOpenSettings={() => setStrategyDrawerOpen(true)}
      />

      {/* 全局统一策略 & 双模式控制条（核心控制变量透明展示） */}
      <div className="strategy-control-bar terminal-panel">
        <div className="strategy-bar-left">
          <div className="seg-control" role="group" aria-label="选股交易模式切换">
            <button
              type="button"
              disabled={switchingMode}
              className={`seg-btn ${strategy.selectionMode === 'fixed' ? 'active' : ''}`}
              onClick={() => handleQuickModeSwitch('fixed')}
            >
              <AimOutlined /> 模式一：指定标的一致交易
            </button>
            <button
              type="button"
              disabled={switchingMode}
              className={`seg-btn ${strategy.selectionMode === 'universe' ? 'active' : ''}`}
              onClick={() => handleQuickModeSwitch('universe')}
            >
              <CompassOutlined /> 模式二：给定范围自主选股
            </button>
          </div>

          <div className="strategy-meta-inline">
            <strong style={{ color: '#0f172a', fontSize: 13 }}>{strategy.name}</strong>
            <span className="strategy-sep">·</span>
            {strategy.selectionMode === 'fixed' ? (
              <span className="mono-num" style={{ fontSize: 12, color: '#475569' }}>
                指定标的 ({strategy.fixedSymbols.length}):{' '}
                {strategy.fixedSymbols.slice(0, 6).join(' / ')}
                {strategy.fixedSymbols.length > 6 ? ' ...' : ''}
              </span>
            ) : (
              <span style={{ fontSize: 12, color: '#475569' }}>
                范围：{strategy.universeScopeLabel}（{strategy.stockPool.length} 只股票/ETF，每轮自选≤{strategy.stocksPerRound}只）
              </span>
            )}
          </div>
        </div>

        <div className="strategy-bar-right">
          <Tooltip
            title={
              overview.providersReadyCount > 0
                ? `当前 .env 已启用 ${overview.providersReadyCount} 个外部 LLM 提供商`
                : '当前 .env 外部 LLM 开关均为 false（不消耗外部 Token）。开启「严格真实LLM」将跳过未启用模型。'
            }
          >
            <Tag
              color={overview.providersReadyCount > 0 ? 'green' : 'default'}
              style={{ margin: 0, fontWeight: 600 }}
            >
              {overview.providersReadyCount > 0
                ? `${overview.providersReadyCount} 个真实 LLM 就绪`
                : '本地零Token演示态'}
            </Tag>
          </Tooltip>

          <Tooltip title="开启后仅调用已在 .env 启用密钥的真实大模型，跳过未配置模型（不走量化演示回退）">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#475569', cursor: 'pointer' }}>
              <Switch size="small" checked={strictLLM} onChange={setStrictLLM} />
              <span>仅跑真实LLM</span>
            </label>
          </Tooltip>

          <Button
            size="small"
            icon={<SettingOutlined />}
            onClick={() => setStrategyDrawerOpen(true)}
            style={{ height: 30, fontWeight: 600 }}
          >
            配置策略 / 标的
          </Button>
          <Button
            size="small"
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={runningRound}
            onClick={handleRunRound}
            style={{ height: 30, fontWeight: 600 }}
          >
            实时研判交易
          </Button>
        </div>
      </div>

      {/* 主工作台：左 68% 收益曲线 + 模型卡 / 右 32% 实盘动态面板 */}
      <div className="arena-workbench">
        <div className="arena-left-col">
          <NavChart
            models={overview.models}
            series={overview.chartSeries}
            mode={mode}
            range={range}
            focusedModelId={focusedModelId}
            onModeChange={setMode}
            onRangeChange={(r) => setRange(r)}
            onClearFocus={() => {
              setFocusedModelId(null);
              setFeedModelFilter('all');
            }}
          />

          {/* 底部模型卡片条（6 张卡片一排齐平） */}
          <div className="model-strip-grid">
            {overview.models.map((m) => {
              const isFocused = focusedModelId === m.id;
              return (
                <div
                  key={m.id}
                  role="button"
                  tabIndex={0}
                  className={`model-strip-card ${isFocused ? 'focused' : ''}`}
                  style={{ ['--card-accent' as any]: m.color }}
                  onClick={() => handleCardClick(m.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleCardClick(m.id);
                    }
                  }}
                >
                  <div className="model-strip-top">
                    <span className="model-strip-name" title={m.name}>
                      {m.name}
                    </span>
                  </div>
                  <div className="model-strip-provider">
                    {getProviderLabel(m.provider)} · {m.openPositionsCount} 持仓
                  </div>
                  <div className="model-strip-assets mono-num">
                    {formatCNY(m.totalAssets, 0)}
                  </div>
                  <div className="model-strip-metrics mono-num">
                    <span
                      style={{
                        fontWeight: 700,
                        color: getPnLColor(range === 'all' ? m.totalReturn : m.periodReturn)
                      }}
                    >
                      {formatSignedPct(range === 'all' ? m.totalReturn : m.periodReturn)}
                    </span>
                    <span style={{ color: '#64748b', fontSize: 11 }}>
                      夏普 {m.sharpeRatio.toFixed(2)}
                    </span>
                  </div>
                  <div className="model-strip-sub mono-num">
                    <span>仓位 {m.positionRatio}%</span>
                    <span
                      className="model-detail-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/model/${m.id}`);
                      }}
                    >
                      详情 <RightOutlined style={{ fontSize: 10 }} />
                    </span>
                  </div>
                </div>
              );
            })}

            <div
              className="model-strip-card"
              style={{ ['--card-accent' as any]: '#94a3b8', cursor: 'default' }}
            >
              <div className="model-strip-top">
                <span className="model-strip-name">{overview.benchmark.name}</span>
              </div>
              <div className="model-strip-provider">真实大盘基准（被动持有）</div>
              <div className="model-strip-assets mono-num">
                {formatCNY(overview.benchmark.finalAssets, 0)}
              </div>
              <div className="model-strip-metrics mono-num">
                <span
                  style={{
                    fontWeight: 700,
                    color: getPnLColor(overview.benchmark.totalReturn)
                  }}
                >
                  {formatSignedPct(overview.benchmark.totalReturn)}
                </span>
                <span style={{ color: '#64748b', fontSize: 11 }}>Alpha 基准</span>
              </div>
              <div className="model-strip-sub mono-num">
                <span>000001.SH</span>
                <span>虚线对比</span>
              </div>
            </div>
          </div>
        </div>

        <LiveFeedPanel
          models={overview.models}
          trades={overview.trades}
          decisions={overview.decisions}
          positions={overview.positions}
          selectedModelFilter={feedModelFilter}
          onSelectModelFilter={(val) => {
            setFeedModelFilter(val);
            setFocusedModelId(val === 'all' ? null : val);
          }}
        />
      </div>

      {/* 同股同策略 · 多模型决策对比矩阵 */}
      <DecisionComparisonMatrix
        matrix={overview.decisionMatrix}
        models={overview.models}
        selectionMode={strategy.selectionMode}
      />

      {/* 全局统一策略 & 双模式抽屉 */}
      <StrategyConfigDrawer
        open={strategyDrawerOpen}
        onClose={() => setStrategyDrawerOpen(false)}
        onUpdated={() => fetchOverview(range, true)}
      />
    </div>
  );
}

export default HomePage;
