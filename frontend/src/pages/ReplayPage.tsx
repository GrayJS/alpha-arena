import { useEffect, useMemo, useState } from 'react';
import { Button, Select, Slider, Space, Spin, Table, Tag, message, Empty } from 'antd';
import {
  PlayCircleOutlined,
  PauseCircleOutlined,
  ReloadOutlined,
  StepBackwardOutlined,
  StepForwardOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine
} from 'recharts';
import { getModels } from '../services/modelService';
import { runBacktest } from '../services/arenaService';
import type { BacktestResult, ModelEntity } from '../types/arena';
import { formatCNY, formatSignedCNY, formatSignedPct, getPnLColor } from '../utils/format';

export default function ReplayPage() {
  const [models, setModels] = useState<ModelEntity[]>([]);
  const [selectedModelIds, setSelectedModelIds] = useState<number[]>([]);
  const [initialCapital, setInitialCapital] = useState<number>(1000000);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);

  // 回放播放器状态
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speedMs, setSpeedMs] = useState<number>(220);

  useEffect(() => {
    const init = async () => {
      try {
        const res = await getModels({ isActive: true, pageSize: 50 });
        const list = res.list || [];
        setModels(list);
        const ids = list.map((m) => m.id);
        setSelectedModelIds(ids);

        if (ids.length > 0) {
          setRunning(true);
          const bt = await runBacktest({ modelIds: ids, initialCapital: 1000000 });
          setResult(bt);
          setFrameIndex(Math.max(0, bt.frames.length - 1));
        }
      } catch (err: any) {
        message.error(err?.message || '初始化历史回放失败');
      } finally {
        setRunning(false);
      }
    };
    init();
  }, []);

  // 自动逐帧播放定时器
  useEffect(() => {
    if (!playing || !result || result.frames.length === 0) return;

    const timer = setInterval(() => {
      setFrameIndex((prev) => {
        if (prev >= result.frames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);

    return () => clearInterval(timer);
  }, [playing, speedMs, result]);

  const handleRunBacktest = async () => {
    if (selectedModelIds.length === 0) {
      message.warning('请至少选择一个参与回测的模型');
      return;
    }
    try {
      setPlaying(false);
      setRunning(true);
      const bt = await runBacktest({
        modelIds: selectedModelIds,
        initialCapital
      });
      setResult(bt);
      setFrameIndex(0);
      setPlaying(true);
      message.success(`回测完成（共 ${bt.config.tradingDays} 个交易日），开始动态竞技回放！`);
    } catch (err: any) {
      message.error(err?.message || '回测执行失败');
    } finally {
      setRunning(false);
    }
  };

  const handlePlayToggle = () => {
    if (!result) return;
    if (frameIndex >= result.frames.length - 1) {
      setFrameIndex(0);
      setPlaying(true);
    } else {
      setPlaying((p) => !p);
    }
  };

  const visibleChartData = useMemo(() => {
    if (!result) return [];
    return result.frames.slice(0, frameIndex + 1).map((f) => {
      const point: Record<string, any> = {
        date: f.date,
        benchmarkReturn: f.benchmarkReturn
      };
      for (const m of result.models) {
        const snap = f.models[m.id];
        if (snap) {
          point[`m_${m.id}`] = snap.returnPct;
        }
      }
      return point;
    });
  }, [result, frameIndex]);

  const currentFrame = result?.frames[frameIndex] || null;

  const liveRanking = useMemo(() => {
    if (!result || !currentFrame) return [];
    return result.models
      .map((m) => ({
        ...m,
        ...(currentFrame.models[m.id] || {
          nav: 1,
          totalAssets: initialCapital,
          returnPct: 0,
          holdingsCount: 0
        })
      }))
      .sort((a, b) => b.returnPct - a.returnPct);
  }, [result, currentFrame, initialCapital]);

  const recentReplayTrades = useMemo(() => {
    if (!result) return [];
    const collected: BacktestResult['frames'][0]['trades'] = [];
    for (let i = frameIndex; i >= 0 && collected.length < 25; i--) {
      const dayTrades = result.frames[i].trades;
      for (let j = dayTrades.length - 1; j >= 0 && collected.length < 25; j--) {
        collected.push(dayTrades[j]);
      }
    }
    return collected;
  }, [result, frameIndex]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* 回测配置栏 */}
      <div className="terminal-panel" style={{ padding: '14px 16px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap'
          }}
        >
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>历史策略回测 & 动态竞技回放</div>
            <div style={{ fontSize: 12, color: '#64748b' }}>
              基于真实历史 K 线严格按 A 股 T+1 / 100 股整数手 / 万 2.5 佣金 + 万 5 印花税逐日回放赛跑
            </div>
          </div>

          <Space wrap>
            <Select
              mode="multiple"
              maxTagCount="responsive"
              style={{ minWidth: 280 }}
              placeholder="选择参与回测的模型"
              value={selectedModelIds}
              onChange={setSelectedModelIds}
              options={models.map((m) => ({ value: m.id, label: m.name }))}
            />
            <Select
              value={initialCapital}
              onChange={setInitialCapital}
              style={{ width: 135 }}
              options={[
                { value: 500000, label: '本金 ¥50 万' },
                { value: 1000000, label: '本金 ¥100 万' },
                { value: 5000000, label: '本金 ¥500 万' }
              ]}
            />
            <Button
              type="primary"
              icon={<ThunderboltOutlined />}
              loading={running}
              onClick={handleRunBacktest}
            >
              运行并开始回放
            </Button>
          </Space>
        </div>
      </div>

      {running && !result ? (
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" tip="正在逐日撮合回测历史行情..." />
        </div>
      ) : !result ? (
        <Empty description="点击上方按钮运行历史回测" />
      ) : (
        <>
          {/* 播放控制条 */}
          <div
            className="terminal-panel"
            style={{
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              flexWrap: 'wrap'
            }}
          >
            <Space>
              <Button
                type="primary"
                icon={playing ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                onClick={handlePlayToggle}
              >
                {playing ? '暂停' : frameIndex >= result.frames.length - 1 ? '重新播放' : '播放'}
              </Button>
              <Button
                icon={<StepBackwardOutlined />}
                disabled={frameIndex <= 0}
                onClick={() => {
                  setPlaying(false);
                  setFrameIndex((i) => Math.max(0, i - 1));
                }}
              />
              <Button
                icon={<StepForwardOutlined />}
                disabled={frameIndex >= result.frames.length - 1}
                onClick={() => {
                  setPlaying(false);
                  setFrameIndex((i) => Math.min(result.frames.length - 1, i + 1));
                }}
              />
              <Button
                icon={<ReloadOutlined />}
                onClick={() => {
                  setPlaying(false);
                  setFrameIndex(0);
                }}
              />
            </Space>

            <div style={{ flex: 1, minWidth: 200 }}>
              <Slider
                min={0}
                max={Math.max(0, result.frames.length - 1)}
                value={frameIndex}
                onChange={(val) => {
                  setPlaying(false);
                  setFrameIndex(val);
                }}
                tooltip={{ formatter: (idx) => result.frames[idx ?? 0]?.date || '' }}
              />
            </div>

            <Space>
              <span className="mono-num" style={{ fontWeight: 700, fontSize: 13 }}>
                {currentFrame?.date} ({frameIndex + 1}/{result.frames.length})
              </span>
              <Select
                size="small"
                value={speedMs}
                onChange={setSpeedMs}
                style={{ width: 88 }}
                options={[
                  { value: 450, label: '0.5x' },
                  { value: 220, label: '1.0x' },
                  { value: 110, label: '2.0x' },
                  { value: 50, label: '4.0x' }
                ]}
              />
            </Space>
          </div>

          {/* 回放主区：左侧动态曲线 + 右侧实时排位与成交带 */}
          <div className="arena-workbench">
            <div className="terminal-panel" style={{ padding: 14 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: 10
                }}
              >
                <span className="terminal-section-title">
                  动态收益率赛跑曲线（% · 虚线为上证指数基准）
                </span>
                {currentFrame && (
                  <span className="mono-num" style={{ fontSize: 12, color: '#64748b' }}>
                    上证基准：{formatSignedPct(currentFrame.benchmarkReturn)}
                  </span>
                )}
              </div>

              <ResponsiveContainer width="100%" height={400}>
                <LineChart data={visibleChartData} margin={{ top: 10, right: 20, left: 6, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={28} />
                  <YAxis
                    domain={['auto', 'auto']}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    width={58}
                    tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`}
                  />
                  <Tooltip formatter={(val: any) => `${Number(val) > 0 ? '+' : ''}${Number(val).toFixed(2)}%`} />
                  <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="4 4" />
                  <Line
                    type="monotone"
                    dataKey="benchmarkReturn"
                    name="上证指数基准"
                    stroke="#94a3b8"
                    strokeDasharray="5 4"
                    strokeWidth={1.6}
                    dot={false}
                    isAnimationActive={false}
                  />
                  {result.models.map((m) => (
                    <Line
                      key={m.id}
                      type="monotone"
                      dataKey={`m_${m.id}`}
                      name={m.name}
                      stroke={m.color}
                      strokeWidth={2.2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* 右侧实时赛况与逐日成交流水 */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="terminal-panel" style={{ padding: 12 }}>
                <div className="terminal-section-title" style={{ marginBottom: 10 }}>
                  当前截点实时排位 ({currentFrame?.date})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {liveRanking.map((m, i) => (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 8px',
                        borderRadius: 6,
                        background: i === 0 ? '#f8fafc' : 'transparent',
                        border: '1px solid #f1f5f9'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="mono-num" style={{ fontWeight: 700, width: 22 }}>
                          #{i + 1}
                        </span>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: m.color }} />
                        <span style={{ fontWeight: 600, fontSize: 12.5 }}>{m.name}</span>
                      </div>
                      <div className="mono-num" style={{ textAlign: 'right' }}>
                        <span style={{ fontWeight: 700, color: getPnLColor(m.returnPct) }}>
                          {formatSignedPct(m.returnPct)}
                        </span>
                        <div style={{ fontSize: 11, color: '#64748b' }}>
                          {formatCNY(m.totalAssets, 0)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="terminal-panel" style={{ padding: 12 }}>
                <div className="terminal-section-title" style={{ marginBottom: 8 }}>
                  回放成交流水（最近触发）
                </div>
                <div
                  className="terminal-scroll"
                  style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}
                >
                  {recentReplayTrades.length === 0 ? (
                    <span style={{ fontSize: 12, color: '#94a3b8' }}>截至当前日期暂无成交</span>
                  ) : (
                    recentReplayTrades.map((t, idx) => (
                      <div
                        key={`${t.date}-${t.modelId}-${t.stockCode}-${idx}`}
                        style={{
                          fontSize: 11.5,
                          padding: '6px 8px',
                          borderRadius: 5,
                          border: '1px solid #f1f5f9',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 6
                        }}
                      >
                        <div>
                          <span className="mono-num" style={{ color: '#94a3b8', marginRight: 6 }}>
                            {t.date.slice(5)}
                          </span>
                          <strong style={{ color: t.modelColor }}>{t.modelName.slice(0, 8)}</strong>{' '}
                          <Tag
                            color={t.action === 'buy' ? 'red' : 'green'}
                            style={{ margin: '0 4px', fontSize: 10, padding: '0 4px' }}
                          >
                            {t.action === 'buy' ? '买' : '卖'}
                          </Tag>
                          <span>{t.stockName}</span>
                        </div>
                        <span
                          className="mono-num"
                          style={{
                            fontWeight: 600,
                            color: t.pnl !== undefined ? getPnLColor(t.pnl) : '#475569'
                          }}
                        >
                          {t.pnl !== undefined ? formatSignedCNY(t.pnl) : `¥${t.price.toFixed(2)}`}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 完整区间回测汇总成绩单 */}
          <div className="terminal-panel" style={{ padding: 14 }}>
            <div className="terminal-section-title" style={{ marginBottom: 10 }}>
              全区间回测绩效汇总 ({result.config.startDate} ~ {result.config.endDate} · 共 {result.config.tradingDays} 交易日)
            </div>
            <Table
              rowKey="modelId"
              size="small"
              pagination={false}
              dataSource={result.summary}
              scroll={{ x: 960 }}
              columns={[
                {
                  title: '模型',
                  dataIndex: 'modelName',
                  render: (name: string, r) => (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                      <span style={{ width: 9, height: 9, borderRadius: '50%', background: r.color }} />
                      {name}
                    </span>
                  )
                },
                {
                  title: '期末总资产',
                  dataIndex: 'finalAssets',
                  align: 'right',
                  render: (v: number) => <span className="mono-num" style={{ fontWeight: 700 }}>{formatCNY(v, 0)}</span>
                },
                {
                  title: '区间收益',
                  dataIndex: 'totalReturn',
                  align: 'right',
                  render: (v: number) => (
                    <span className="mono-num" style={{ fontWeight: 700, color: getPnLColor(v) }}>
                      {formatSignedPct(v)}
                    </span>
                  )
                },
                {
                  title: '超额 Alpha',
                  dataIndex: 'alpha',
                  align: 'right',
                  render: (v: number) => (
                    <span className="mono-num" style={{ color: getPnLColor(v) }}>
                      {formatSignedPct(v)}
                    </span>
                  )
                },
                {
                  title: '夏普比率',
                  dataIndex: 'sharpeRatio',
                  align: 'right',
                  render: (v: number) => <span className="mono-num">{v.toFixed(2)}</span>
                },
                {
                  title: '最大回撤',
                  dataIndex: 'maxDrawdown',
                  align: 'right',
                  render: (v: number) => <span className="mono-num" style={{ color: '#079455' }}>-{v.toFixed(2)}%</span>
                },
                {
                  title: '胜率 / 盈亏比',
                  key: 'wr',
                  align: 'right',
                  render: (_, r) => <span className="mono-num">{r.winRate}% / {r.profitFactor}</span>
                },
                {
                  title: '成交笔数 / 累计费用',
                  key: 'fee',
                  align: 'right',
                  render: (_, r) => (
                    <span className="mono-num" style={{ color: '#64748b' }}>
                      {r.totalTrades} 笔 · ¥{r.totalFees.toFixed(0)}
                    </span>
                  )
                }
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}
