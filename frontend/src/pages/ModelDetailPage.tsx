import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Tabs,
  Tag,
  Spin,
  Alert,
  Table,
  Button,
  Space,
  Select,
  Input,
  Progress,
  Empty,
  message
} from 'antd';
import {
  ArrowLeftOutlined,
  DownloadOutlined,
  RobotOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine
} from 'recharts';
import { getModelById, analyzeStock } from '../services/modelService';
import { getNavData, getTrades, getTradeStats, type NavDataResponse, type TradeStats } from '../services/accountService';
import { getDecisions, getMarketStocks, getPositions } from '../services/arenaService';
import type {
  AIAnalysisResult,
  DecisionLogItem,
  ModelEntity,
  PositionItem,
  StockQuote,
  TradeItem
} from '../types/arena';
import {
  exportToCSV,
  formatCNY,
  formatSignedCNY,
  formatSignedPct,
  getPnLColor,
  getProviderLabel,
  getRiskProfileMeta
} from '../utils/format';

function ModelDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const modelId = Number(id);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState<ModelEntity | null>(null);
  const [navData, setNavData] = useState<NavDataResponse | null>(null);
  const [trades, setTrades] = useState<TradeItem[]>([]);
  const [tradeStats, setTradeStats] = useState<TradeStats | null>(null);
  const [positions, setPositions] = useState<PositionItem[]>([]);
  const [decisions, setDecisions] = useState<DecisionLogItem[]>([]);
  const [stocks, setStocks] = useState<StockQuote[]>([]);

  // 交易筛选
  const [tradeSearch, setTradeSearch] = useState('');
  const [tradeAction, setTradeAction] = useState<'all' | 'buy' | 'sell'>('all');

  // 实时 AI 诊股
  const [selectedStock, setSelectedStock] = useState<string>('600519');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<AIAnalysisResult | null>(null);

  useEffect(() => {
    if (!Number.isFinite(modelId)) {
      setError('无效的模型 ID');
      setLoading(false);
      return;
    }

    const fetchAll = async () => {
      try {
        setLoading(true);
        setError(null);
        const [m, nav, tradeRes, stats, posList, decRes, stockList] = await Promise.all([
          getModelById(modelId),
          getNavData(modelId),
          getTrades({ modelId, pageSize: 200 }),
          getTradeStats(modelId),
          getPositions(modelId),
          getDecisions({ modelId, pageSize: 60 }),
          getMarketStocks()
        ]);

        setModel(m);
        setNavData(nav);
        setTrades(tradeRes.list || []);
        setTradeStats(stats);
        setPositions(posList || []);
        setDecisions(decRes.list || []);
        setStocks(stockList || []);
        if (stockList && stockList.length > 0) {
          setSelectedStock(stockList[0].stockCode);
        }
      } catch (err: any) {
        console.error('加载模型详情失败:', err);
        setError(err?.message || '加载模型详情失败');
      } finally {
        setLoading(false);
      }
    };

    fetchAll();
  }, [modelId]);

  const filteredTrades = useMemo(() => {
    const q = tradeSearch.trim().toLowerCase();
    return trades.filter((t) => {
      if (tradeAction !== 'all' && t.action !== tradeAction) return false;
      if (q && !t.stockCode.toLowerCase().includes(q) && !t.stockName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [trades, tradeSearch, tradeAction]);

  const handleAnalyze = async () => {
    if (!selectedStock) return;
    try {
      setAnalyzing(true);
      const stockInfo = stocks.find((s) => s.stockCode === selectedStock);
      const res = await analyzeStock({
        modelId,
        stockCode: selectedStock,
        stockName: stockInfo?.stockName,
        currentPrice: stockInfo?.close,
        preferLLM: true
      });
      setAnalysisResult(res);
      message.success('AI 诊股分析已生成');
    } catch (err: any) {
      message.error(err?.message || 'AI 诊股分析失败');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleExportCSV = () => {
    exportToCSV(
      `${model?.name || 'model'}-trades.csv`,
      ['日期', '代码', '名称', '方向', '价格', '数量', '成交额', '佣金', '印花税', '净盈亏', '持仓天数'],
      filteredTrades.map((t) => [
        t.date,
        t.stockCode,
        t.stockName,
        t.action === 'buy' ? '买入' : '卖出',
        t.price.toFixed(2),
        t.volume,
        t.amount.toFixed(2),
        t.commission.toFixed(2),
        t.stampTax.toFixed(2),
        t.pnl !== null ? t.pnl.toFixed(2) : '',
        t.holdingDays ?? ''
      ])
    );
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" tip="正在加载模型档案..." />
      </div>
    );
  }

  if (error || !model) {
    return (
      <div style={{ maxWidth: 720, margin: '40px auto' }}>
        <Alert message={error || '模型不存在'} type="error" showIcon />
        <Button style={{ marginTop: 16 }} icon={<ArrowLeftOutlined />} onClick={() => navigate('/')}>
          返回竞技场首页
        </Button>
      </div>
    );
  }

  const latestNav = navData?.list[navData.list.length - 1];
  const stats = navData?.stats;
  const risk = getRiskProfileMeta(model.riskProfile);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* 顶部返回与模型身份头部 */}
      <div className="terminal-panel" style={{ padding: '16px 20px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap'
          }}
        >
          <div>
            <Space style={{ marginBottom: 8 }}>
              <Button size="small" icon={<ArrowLeftOutlined />} onClick={() => navigate(-1)}>
                返回
              </Button>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: 4,
                  color: risk.color,
                  background: risk.bg
                }}
              >
                {risk.label}
              </span>
              <Tag color={model.isActive ? 'green' : 'default'} style={{ margin: 0 }}>
                {model.isActive ? '实盘运行中' : '已暂停'}
              </Tag>
            </Space>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  background: model.color || '#2563eb'
                }}
              />
              <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{model.name}</h1>
              <span className="mono-num" style={{ fontSize: 12, color: '#64748b' }}>
                {getProviderLabel(model.provider)} · {model.modelName || model.algorithm}
              </span>
            </div>

            {model.description && (
              <p style={{ color: '#475569', marginTop: 8, marginBottom: 0, maxWidth: 820 }}>
                {model.description}
              </p>
            )}
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', letterSpacing: '0.05em' }}>
              当前总资产（初始 {formatCNY(model.initialCapital, 0)}）
            </div>
            <div className="mono-num" style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.2 }}>
              {formatCNY(latestNav?.totalAssets ?? model.initialCapital, 2)}
            </div>
            <div className="mono-num" style={{ fontSize: 13, marginTop: 2 }}>
              单位净值 <strong>{stats?.currentNav || '1.0000'}</strong> ·{' '}
              <strong style={{ color: getPnLColor(stats?.totalReturnNum) }}>
                {formatSignedPct(stats?.totalReturnNum ?? 0)}
              </strong>
            </div>
          </div>
        </div>

        {model.systemPrompt && (
          <div
            style={{
              marginTop: 14,
              padding: '10px 14px',
              background: '#f8fafc',
              borderRadius: 6,
              borderLeft: `3px solid ${model.color || '#2563eb'}`,
              fontSize: 12.5,
              color: '#475569'
            }}
          >
            <strong style={{ color: '#0f172a' }}>策略提示词（System Prompt）：</strong>
            {model.systemPrompt}
          </div>
        )}
      </div>

      {/* 6 项核心量化指标卡 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 10
        }}
      >
        <div className="terminal-panel" style={{ padding: '12px 14px' }}>
          <div className="terminal-section-title">累计 / 年化收益</div>
          <div
            className="mono-num"
            style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: getPnLColor(stats?.totalReturnNum) }}
          >
            {formatSignedPct(stats?.totalReturnNum ?? 0)}
          </div>
          <div className="mono-num" style={{ fontSize: 11.5, color: '#64748b' }}>
            年化 {formatSignedPct(stats?.annualizedReturn ?? 0)}
          </div>
        </div>

        <div className="terminal-panel" style={{ padding: '12px 14px' }}>
          <div className="terminal-section-title">超额 Alpha</div>
          <div
            className="mono-num"
            style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: getPnLColor(stats?.alpha) }}
          >
            {formatSignedPct(stats?.alpha ?? 0)}
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b' }}>相对上证指数基准</div>
        </div>

        <div className="terminal-panel" style={{ padding: '12px 14px' }}>
          <div className="terminal-section-title">年化夏普比率</div>
          <div className="mono-num" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {(stats?.sharpeRatio ?? 0).toFixed(2)}
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b' }}>无风险利率 2.5%</div>
        </div>

        <div className="terminal-panel" style={{ padding: '12px 14px' }}>
          <div className="terminal-section-title">最大回撤</div>
          <div className="mono-num" style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: '#079455' }}>
            -{(stats?.maxDrawdown ?? 0).toFixed(2)}%
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b' }}>统计周期 {stats?.period ?? 0} 交易日</div>
        </div>

        <div className="terminal-panel" style={{ padding: '12px 14px' }}>
          <div className="terminal-section-title">平仓胜率 / 盈亏比</div>
          <div className="mono-num" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {tradeStats?.winRate || '0.0%'}
          </div>
          <div className="mono-num" style={{ fontSize: 11.5, color: '#64748b' }}>
            盈亏比 {tradeStats?.profitFactor?.toFixed(2) || '0.00'} · 共 {tradeStats?.totalTrades || 0} 笔
          </div>
        </div>

        <div className="terminal-panel" style={{ padding: '12px 14px' }}>
          <div className="terminal-section-title">资金结构（现金 / 持仓）</div>
          <div className="mono-num" style={{ fontSize: 16, fontWeight: 700, marginTop: 6 }}>
            {formatCNY(latestNav?.positions ?? 0, 0)}
          </div>
          <div className="mono-num" style={{ fontSize: 11.5, color: '#64748b' }}>
            可用现金 {formatCNY(latestNav?.cash ?? model.initialCapital, 0)}
          </div>
        </div>
      </div>

      {/* 详情页多标签内容 */}
      <div className="terminal-panel" style={{ padding: '6px 18px 18px' }}>
        <Tabs
          items={[
            {
              key: 'charts',
              label: '净值与回撤分析',
              children: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <div>
                    <div className="terminal-section-title" style={{ marginBottom: 8 }}>
                      单位净值曲线 vs 上证基准（起始归一化 1.0000）
                    </div>
                    <ResponsiveContainer width="100%" height={340}>
                      <LineChart data={navData?.list || []} syncId="modelDetailSync">
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={30} />
                        <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: '#64748b' }} width={58} />
                        <Tooltip />
                        <ReferenceLine y={1} stroke="#94a3b8" strokeDasharray="4 4" />
                        <Line
                          type="monotone"
                          dataKey="nav"
                          name={model.name}
                          stroke={model.color || '#2563eb'}
                          strokeWidth={2.4}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="benchmarkNav"
                          name="上证指数基准"
                          stroke="#94a3b8"
                          strokeDasharray="5 4"
                          strokeWidth={1.6}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>

                  <div>
                    <div className="terminal-section-title" style={{ marginBottom: 8 }}>
                      动态水下回撤曲线（%）
                    </div>
                    <ResponsiveContainer width="100%" height={180}>
                      <AreaChart data={navData?.list || []} syncId="modelDetailSync">
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={30} />
                        <YAxis
                          domain={['auto', 0]}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          width={58}
                          tickFormatter={(v) => `${v}%`}
                        />
                        <Tooltip formatter={(val: any) => [`${val}%`, '回撤']} />
                        <Area
                          type="monotone"
                          dataKey="drawdown"
                          stroke="#079455"
                          fill="#d1fadf"
                          strokeWidth={1.6}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )
            },
            {
              key: 'positions',
              label: `当前持仓 (${positions.length})`,
              children: (
                <Table
                  rowKey="id"
                  dataSource={positions}
                  pagination={false}
                  locale={{ emptyText: <Empty description="当前空仓" /> }}
                  columns={[
                    {
                      title: '标的',
                      key: 'stock',
                      render: (_, r) => (
                        <span>
                          <strong>{r.stockName}</strong>{' '}
                          <span className="mono-num" style={{ color: '#64748b', fontSize: 12 }}>
                            {r.stockCode}
                          </span>
                        </span>
                      )
                    },
                    {
                      title: '持股 / 可卖 (T+1)',
                      key: 'vol',
                      align: 'right',
                      render: (_, r) => (
                        <span className="mono-num">
                          <strong>{r.volume.toLocaleString()}</strong> / {r.availableVolume.toLocaleString()}
                        </span>
                      )
                    },
                    {
                      title: '持仓成本',
                      dataIndex: 'avgCost',
                      align: 'right',
                      render: (v: number) => <span className="mono-num">¥{v.toFixed(2)}</span>
                    },
                    {
                      title: '最新价',
                      dataIndex: 'currentPrice',
                      align: 'right',
                      render: (v: number) => <span className="mono-num">¥{v.toFixed(2)}</span>
                    },
                    {
                      title: '持仓市值',
                      dataIndex: 'marketValue',
                      align: 'right',
                      render: (v: number) => <span className="mono-num">{formatCNY(v, 2)}</span>
                    },
                    {
                      title: '浮动盈亏',
                      key: 'upnl',
                      align: 'right',
                      render: (_, r) => (
                        <span className="mono-num" style={{ fontWeight: 700, color: getPnLColor(r.unrealizedPnl) }}>
                          {formatSignedCNY(r.unrealizedPnl)} ({formatSignedPct(r.unrealizedPnlPercent)})
                        </span>
                      )
                    },
                    {
                      title: '建仓日期',
                      dataIndex: 'buyDate',
                      render: (v: string) => <span className="mono-num">{v}</span>
                    }
                  ]}
                />
              )
            },
            {
              key: 'trades',
              label: `交易明细 (${trades.length})`,
              children: (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      marginBottom: 12,
                      gap: 10,
                      flexWrap: 'wrap'
                    }}
                  >
                    <Space>
                      <Input.Search
                        placeholder="搜索股票代码或名称"
                        allowClear
                        value={tradeSearch}
                        onChange={(e) => setTradeSearch(e.target.value)}
                        style={{ width: 220 }}
                      />
                      <Select
                        value={tradeAction}
                        onChange={(v) => setTradeAction(v)}
                        style={{ width: 100 }}
                        options={[
                          { value: 'all', label: '全部方向' },
                          { value: 'buy', label: '仅买入' },
                          { value: 'sell', label: '仅卖出' }
                        ]}
                      />
                    </Space>
                    <Button icon={<DownloadOutlined />} onClick={handleExportCSV}>
                      导出交易记录 CSV
                    </Button>
                  </div>

                  <Table
                    rowKey="id"
                    dataSource={filteredTrades}
                    pagination={{ pageSize: 15 }}
                    scroll={{ x: 960 }}
                    size="small"
                    columns={[
                      {
                        title: '日期',
                        dataIndex: 'date',
                        width: 108,
                        render: (v: string) => <span className="mono-num">{v}</span>
                      },
                      {
                        title: '标的',
                        key: 'stock',
                        width: 150,
                        render: (_, r) => (
                          <span>
                            <strong>{r.stockName}</strong>{' '}
                            <span className="mono-num" style={{ color: '#64748b', fontSize: 11 }}>
                              {r.stockCode}
                            </span>
                          </span>
                        )
                      },
                      {
                        title: '方向',
                        dataIndex: 'action',
                        width: 72,
                        render: (v: string) => (
                          <span className={`pill-badge ${v === 'buy' ? 'pill-up' : 'pill-down'}`}>
                            {v === 'buy' ? '买入' : '卖出'}
                          </span>
                        )
                      },
                      {
                        title: '成交价',
                        dataIndex: 'price',
                        align: 'right',
                        width: 96,
                        render: (v: number) => <span className="mono-num">¥{Number(v).toFixed(2)}</span>
                      },
                      {
                        title: '数量',
                        dataIndex: 'volume',
                        align: 'right',
                        width: 88,
                        render: (v: number) => <span className="mono-num">{Number(v).toLocaleString()}</span>
                      },
                      {
                        title: '成交额',
                        dataIndex: 'amount',
                        align: 'right',
                        width: 112,
                        render: (v: number) => <span className="mono-num">{formatCNY(v, 0)}</span>
                      },
                      {
                        title: '总费用',
                        dataIndex: 'totalFee',
                        align: 'right',
                        width: 86,
                        render: (v: number) => <span className="mono-num">¥{Number(v || 0).toFixed(2)}</span>
                      },
                      {
                        title: '净盈亏',
                        dataIndex: 'pnl',
                        align: 'right',
                        width: 140,
                        render: (v: number | null, r) =>
                          v === null || v === undefined ? (
                            <span style={{ color: '#94a3b8' }}>-</span>
                          ) : (
                            <span className="mono-num" style={{ fontWeight: 700, color: getPnLColor(v) }}>
                              {formatSignedCNY(v)}
                              {r.pnlPercent !== null ? ` (${formatSignedPct(r.pnlPercent, 1)})` : ''}
                            </span>
                          )
                      },
                      {
                        title: '持仓天数',
                        dataIndex: 'holdingDays',
                        align: 'right',
                        width: 82,
                        render: (v: number | null) => <span className="mono-num">{v ? `${v}天` : '-'}</span>
                      }
                    ]}
                  />
                </div>
              )
            },
            {
              key: 'decisions',
              label: `ModelChat 日志 (${decisions.length})`,
              children:
                decisions.length === 0 ? (
                  <Empty description="暂无 AI 决策日志" />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {decisions.map((d) => (
                      <div className="feed-card" key={d.id}>
                        <div className="feed-card-head">
                          <Space>
                            <strong style={{ fontSize: 13 }}>
                              {d.stockName} ({d.stockCode})
                            </strong>
                            <Tag
                              color={d.action === 'buy' ? 'red' : d.action === 'sell' ? 'green' : 'default'}
                              style={{ margin: 0, fontWeight: 700 }}
                            >
                              {d.action === 'buy' ? '建议买入' : d.action === 'sell' ? '建议卖出' : '观望'}
                            </Tag>
                            <span className="mono-num" style={{ fontSize: 12, color: '#475569' }}>
                              信心度 {d.confidence}%
                            </span>
                            {d.targetPrice && (
                              <span className="mono-num" style={{ fontSize: 12, color: '#64748b' }}>
                                目标价 ¥{d.targetPrice.toFixed(2)}
                              </span>
                            )}
                          </Space>
                          <span className="mono-num" style={{ fontSize: 12, color: '#64748b' }}>
                            {d.date}
                          </span>
                        </div>
                        <p className="chat-reasoning" style={{ marginTop: 8 }}>
                          {d.reasoning}
                        </p>
                        <div className="chat-footer">
                          <span>来源：{d.source === 'llm' ? '真实 LLM 推理' : '内置量化多因子引擎'}</span>
                          <span style={{ color: d.executed ? '#067647' : '#64748b' }}>
                            {d.executionNote}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
            },
            {
              key: 'analyze',
              label: (
                <span>
                  <RobotOutlined /> AI 实时诊股
                </span>
              ),
              children: (
                <div style={{ maxWidth: 760 }}>
                  <p style={{ color: '#475569', marginBottom: 14 }}>
                    实时调用 <strong>{model.name}</strong>，结合该股票近期均线、RSI 技术指标与模型当前账户持仓，输出结构化交易建议。
                  </p>
                  <Space wrap style={{ marginBottom: 18 }}>
                    <Select
                      showSearch
                      value={selectedStock}
                      onChange={setSelectedStock}
                      style={{ width: 260 }}
                      options={stocks.map((s) => ({
                        value: s.stockCode,
                        label: `${s.stockName} (${s.stockCode}) · ¥${s.close.toFixed(2)}`
                      }))}
                    />
                    <Button
                      type="primary"
                      icon={<ThunderboltOutlined />}
                      loading={analyzing}
                      onClick={handleAnalyze}
                    >
                      立即生成 AI 分析
                    </Button>
                  </Space>

                  {analysisResult && (
                    <div
                      className="terminal-panel"
                      style={{ padding: 18, background: '#f8fafc', borderColor: '#cbd5e1' }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: 12
                        }}
                      >
                        <Space size={10}>
                          <span style={{ fontSize: 16, fontWeight: 800 }}>
                            {analysisResult.stockName} ({analysisResult.stockCode})
                          </span>
                          <Tag
                            color={
                              analysisResult.action === 'buy'
                                ? 'red'
                                : analysisResult.action === 'sell'
                                  ? 'green'
                                  : 'default'
                            }
                            style={{ fontWeight: 700, fontSize: 13, padding: '2px 10px' }}
                          >
                            {analysisResult.action === 'buy'
                              ? 'BUY 买入'
                              : analysisResult.action === 'sell'
                                ? 'SELL 卖出'
                                : 'HOLD 观望'}
                          </Tag>
                        </Space>
                        <Tag>{analysisResult.source === 'llm' ? '真实 LLM 响应' : '内置量化引擎回退'}</Tag>
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(3, 1fr)',
                          gap: 12,
                          marginBottom: 14
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>模型信心度</div>
                          <Progress
                            percent={analysisResult.confidence}
                            size="small"
                            strokeColor={model.color || '#0f172a'}
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>预期目标价</div>
                          <div className="mono-num" style={{ fontSize: 16, fontWeight: 700 }}>
                            {analysisResult.expectedPrice ? `¥${analysisResult.expectedPrice.toFixed(2)}` : '-'}
                          </div>
                        </div>
                        <div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>建议单票仓位</div>
                          <div className="mono-num" style={{ fontSize: 16, fontWeight: 700 }}>
                            {analysisResult.suggestedWeight
                              ? `${(analysisResult.suggestedWeight * 100).toFixed(0)}%`
                              : '-'}
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          borderRadius: 6,
                          padding: 14,
                          lineHeight: 1.7,
                          color: '#0f172a'
                        }}
                      >
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>
                          AI 分析逻辑
                        </div>
                        {analysisResult.reasoning}
                      </div>
                    </div>
                  )}
                </div>
              )
            }
          ]}
        />
      </div>
    </div>
  );
}

export default ModelDetailPage;
