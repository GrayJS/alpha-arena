import { useEffect, useState, useMemo } from 'react';
import { Table, Button, Select, Space, Spin, Alert, Tag } from 'antd';
import { TrophyOutlined, LineChartOutlined, PlayCircleOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useNavigate } from 'react-router-dom';
import { getLeaderboard } from '../services/leaderboardService';
import type { LeaderboardItem } from '../types/arena';
import {
  formatCNY,
  formatSignedPct,
  getPnLColor,
  getProviderLabel,
  getRiskProfileMeta
} from '../utils/format';

function MiniSparkline({ values, color }: { values: number[]; color: string }) {
  if (!values || values.length < 2) {
    return <span style={{ color: '#94a3b8', fontSize: 11 }}>-</span>;
  }
  const width = 92;
  const height = 28;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 0.01;

  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (width - 4) + 2;
      const y = height - 3 - ((v - min) / span) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} style={{ display: 'block' }}>
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points}
      />
    </svg>
  );
}

function LeaderboardPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<LeaderboardItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<'total' | '3m' | 'month' | 'week'>('total');
  const [riskProfile, setRiskProfile] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'return' | 'sharpe' | 'alpha' | 'winRate' | 'drawdown'>('return');

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setError(null);
        const list = await getLeaderboard({
          period,
          riskProfile,
          sortBy,
          sortOrder: sortBy === 'drawdown' ? 'asc' : 'desc'
        });
        setData(list || []);
      } catch (err: any) {
        console.error('加载排行榜失败:', err);
        setError(err?.message || '加载排行榜失败，请稍后重试');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [period, riskProfile, sortBy]);

  const summary = useMemo(() => {
    if (data.length === 0) return null;
    const bestReturn = [...data].sort((a, b) => parseFloat(b.totalReturn) - parseFloat(a.totalReturn))[0];
    const bestSharpe = [...data].sort((a, b) => parseFloat(b.sharpeRatio) - parseFloat(a.sharpeRatio))[0];
    const totalTrades = data.reduce((s, d) => s + d.totalTrades, 0);
    return { bestReturn, bestSharpe, totalTrades, count: data.length };
  }, [data]);

  const columns: ColumnsType<LeaderboardItem> = [
    {
      title: '排名',
      dataIndex: 'rank',
      key: 'rank',
      width: 68,
      align: 'center',
      render: (rank: number) => (
        <span className="mono-num" style={{ fontWeight: 700 }}>
          {rank === 1 ? (
            <TrophyOutlined style={{ color: '#eab308', fontSize: 16 }} />
          ) : rank === 2 ? (
            <span style={{ color: '#64748b' }}>#2</span>
          ) : rank === 3 ? (
            <span style={{ color: '#b45309' }}>#3</span>
          ) : (
            `#${rank}`
          )}
        </span>
      )
    },
    {
      title: 'AI 模型',
      dataIndex: 'modelName',
      key: 'modelName',
      width: 240,
      render: (_, record) => {
        const risk = getRiskProfileMeta(record.riskProfile);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: record.color,
                  flexShrink: 0
                }}
              />
              <a
                onClick={() => navigate(`/model/${record.modelId}`)}
                style={{ fontWeight: 700, color: '#0f172a' }}
              >
                {record.modelName}
              </a>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 17 }}>
              <span style={{ fontSize: 11, color: '#64748b' }}>{getProviderLabel(record.provider)}</span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  padding: '0 6px',
                  borderRadius: 4,
                  color: risk.color,
                  background: risk.bg
                }}
              >
                {risk.label}
              </span>
            </div>
          </div>
        );
      }
    },
    {
      title: '走势',
      key: 'sparkline',
      width: 110,
      render: (_, record) => <MiniSparkline values={record.sparkline} color={record.color} />
    },
    {
      title: '当前总资产',
      dataIndex: 'currentAssets',
      key: 'currentAssets',
      width: 130,
      align: 'right',
      render: (val: number) => (
        <span className="mono-num" style={{ fontWeight: 700 }}>
          {formatCNY(val, 0)}
        </span>
      )
    },
    {
      title: '区间收益率',
      dataIndex: 'totalReturn',
      key: 'totalReturn',
      width: 112,
      align: 'right',
      sorter: (a, b) => parseFloat(a.totalReturn) - parseFloat(b.totalReturn),
      render: (val: string) => (
        <span className="mono-num" style={{ fontWeight: 700, color: getPnLColor(val) }}>
          {formatSignedPct(val)}
        </span>
      )
    },
    {
      title: '年化收益',
      dataIndex: 'annualizedReturn',
      key: 'annualizedReturn',
      width: 105,
      align: 'right',
      render: (val: string) => (
        <span className="mono-num" style={{ color: getPnLColor(val) }}>
          {formatSignedPct(val)}
        </span>
      )
    },
    {
      title: '超额 Alpha',
      dataIndex: 'alpha',
      key: 'alpha',
      width: 105,
      align: 'right',
      sorter: (a, b) => parseFloat(a.alpha) - parseFloat(b.alpha),
      render: (val: string) => (
        <span className="mono-num" style={{ fontWeight: 600, color: getPnLColor(val) }}>
          {formatSignedPct(val)}
        </span>
      )
    },
    {
      title: '夏普比率',
      dataIndex: 'sharpeRatio',
      key: 'sharpeRatio',
      width: 96,
      align: 'right',
      sorter: (a, b) => parseFloat(a.sharpeRatio) - parseFloat(b.sharpeRatio),
      render: (val: string) => <span className="mono-num" style={{ fontWeight: 600 }}>{val}</span>
    },
    {
      title: '最大回撤',
      dataIndex: 'maxDrawdown',
      key: 'maxDrawdown',
      width: 96,
      align: 'right',
      sorter: (a, b) => parseFloat(a.maxDrawdown) - parseFloat(b.maxDrawdown),
      render: (val: string) => (
        <span className="mono-num" style={{ color: '#079455', fontWeight: 600 }}>
          -{val}%
        </span>
      )
    },
    {
      title: '胜率 / 盈亏比',
      key: 'winRate',
      width: 122,
      align: 'right',
      render: (_, record) => (
        <span className="mono-num" style={{ fontSize: 12 }}>
          <strong>{record.winRate}</strong>
          <span style={{ color: '#94a3b8' }}> / {record.profitFactor}</span>
        </span>
      )
    },
    {
      title: '仓位 / 成交',
      key: 'trades',
      width: 112,
      align: 'right',
      render: (_, record) => (
        <span className="mono-num" style={{ fontSize: 12, color: '#475569' }}>
          {record.positionRatio}% · {record.totalTrades}笔
        </span>
      )
    },
    {
      title: '操作',
      key: 'action',
      width: 108,
      align: 'center',
      render: (_, record) => (
        <Button
          type="link"
          size="small"
          icon={<LineChartOutlined />}
          onClick={() => navigate(`/model/${record.modelId}`)}
        >
          详情
        </Button>
      )
    }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* 顶部概览 KPI */}
      {summary && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 12
          }}
        >
          <div className="terminal-panel" style={{ padding: '14px 16px' }}>
            <div className="terminal-section-title">参赛活跃模型</div>
            <div className="mono-num" style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>
              {summary.count} <span style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>个实盘 AI</span>
            </div>
          </div>

          <div className="terminal-panel" style={{ padding: '14px 16px' }}>
            <div className="terminal-section-title">收益领跑冠军</div>
            <div
              className="mono-num"
              style={{
                fontSize: 26,
                fontWeight: 700,
                marginTop: 4,
                color: getPnLColor(summary.bestReturn.totalReturn)
              }}
            >
              {formatSignedPct(summary.bestReturn.totalReturn)}
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
              {summary.bestReturn.modelName}
            </div>
          </div>

          <div className="terminal-panel" style={{ padding: '14px 16px' }}>
            <div className="terminal-section-title">最佳风险收益比（夏普）</div>
            <div className="mono-num" style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>
              {summary.bestSharpe.sharpeRatio}
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
              {summary.bestSharpe.modelName}
            </div>
          </div>

          <div className="terminal-panel" style={{ padding: '14px 16px' }}>
            <div className="terminal-section-title">累计模拟成交</div>
            <div className="mono-num" style={{ fontSize: 26, fontWeight: 700, marginTop: 4 }}>
              {summary.totalTrades} <span style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>笔委托</span>
            </div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
              含真实 A 股佣金与印花税计提
            </div>
          </div>
        </div>
      )}

      {/* 主排行表 */}
      <div className="terminal-panel">
        <div className="terminal-panel-header" style={{ flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 16, fontWeight: 800 }}>AI 量化模型竞技排行榜</span>
            <Tag style={{ margin: 0 }}>基准：上证指数 Buy&Hold</Tag>
          </div>

          <Space wrap>
            <Select
              value={period}
              onChange={(v) => setPeriod(v)}
              style={{ width: 110 }}
              options={[
                { value: 'total', label: '全周期' },
                { value: '3m', label: '近 3 月' },
                { value: 'month', label: '近 1 月' },
                { value: 'week', label: '近 1 周' }
              ]}
            />
            <Select
              value={riskProfile}
              onChange={(v) => setRiskProfile(v)}
              style={{ width: 120 }}
              options={[
                { value: 'all', label: '全部风格' },
                { value: 'aggressive', label: '激进进取' },
                { value: 'moderate', label: '平衡多因子' },
                { value: 'conservative', label: '稳健防守' }
              ]}
            />
            <Select
              value={sortBy}
              onChange={(v) => setSortBy(v)}
              style={{ width: 136 }}
              options={[
                { value: 'return', label: '按收益率排序' },
                { value: 'alpha', label: '按超额 Alpha' },
                { value: 'sharpe', label: '按夏普比率' },
                { value: 'winRate', label: '按胜率排序' },
                { value: 'drawdown', label: '按最小回撤' }
              ]}
            />
            <Button
              icon={<PlayCircleOutlined />}
              onClick={() => navigate('/replay')}
            >
              进入历史回放对比
            </Button>
          </Space>
        </div>

        <div style={{ padding: 12 }}>
          {error ? (
            <Alert message={error} type="error" showIcon />
          ) : loading ? (
            <div style={{ textAlign: 'center', padding: 60 }}>
              <Spin size="large" />
            </div>
          ) : (
            <Table
              columns={columns}
              dataSource={data}
              rowKey="modelId"
              pagination={{ pageSize: 15, hideOnSinglePage: true }}
              scroll={{ x: 1120 }}
              size="middle"
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default LeaderboardPage;
