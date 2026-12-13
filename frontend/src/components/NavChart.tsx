import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine
} from 'recharts';
import { Empty } from 'antd';
import type { ArenaModelCard } from '../types/arena';
import { formatCNY, formatSignedPct } from '../utils/format';

export type ChartMode = 'assets' | 'return';
export type TimeRange = 'all' | '3m' | '1m' | '1w';

interface NavChartProps {
  models: ArenaModelCard[];
  series: Array<Record<string, any>>;
  mode: ChartMode;
  range: TimeRange;
  focusedModelId: number | null;
  onModeChange: (mode: ChartMode) => void;
  onRangeChange: (range: TimeRange) => void;
  onClearFocus?: () => void;
  height?: number;
}

const RANGE_OPTIONS: Array<{ key: TimeRange; label: string }> = [
  { key: 'all', label: '全部' },
  { key: '3m', label: '近3月' },
  { key: '1m', label: '近1月' },
  { key: '1w', label: '近1周' }
];

function CustomTooltip({
  active,
  payload,
  label,
  mode
}: {
  active?: boolean;
  payload?: any[];
  label?: string;
  mode: ChartMode;
}) {
  if (!active || !payload || payload.length === 0) return null;

  const sorted = [...payload].sort((a, b) => Number(b.value) - Number(a.value));

  return (
    <div className="arena-tooltip">
      <div className="arena-tooltip-date mono-num">{label}</div>
      <div className="arena-tooltip-list">
        {sorted.map((entry) => (
          <div className="arena-tooltip-row" key={entry.dataKey}>
            <span className="arena-tooltip-left">
              <span
                className="arena-tooltip-dot"
                style={{
                  background: entry.stroke,
                  borderStyle: entry.dataKey.includes('benchmark') ? 'dashed' : 'solid'
                }}
              />
              <span className="arena-tooltip-name">{entry.name}</span>
            </span>
            <span className="arena-tooltip-val mono-num">
              {mode === 'assets'
                ? formatCNY(entry.value, 0)
                : formatSignedPct(entry.value, 2)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function NavChart({
  models,
  series,
  mode,
  range,
  focusedModelId,
  onModeChange,
  onRangeChange,
  onClearFocus,
  height = 440
}: NavChartProps) {
  const benchKey = mode === 'assets' ? 'benchmarkAssets' : 'benchmarkReturn';

  return (
    <div className="arena-chart-panel terminal-panel">
      <div className="arena-chart-toolbar">
        <div className="seg-control" role="group" aria-label="视图单位切换">
          <button
            type="button"
            className={`seg-btn mono-num ${mode === 'assets' ? 'active' : ''}`}
            onClick={() => onModeChange('assets')}
          >
            ¥ 总资产
          </button>
          <button
            type="button"
            className={`seg-btn mono-num ${mode === 'return' ? 'active' : ''}`}
            onClick={() => onModeChange('return')}
          >
            % 收益率
          </button>
        </div>

        <div className="arena-chart-heading">
          <span className="arena-chart-title">
            {mode === 'assets' ? 'TOTAL ACCOUNT VALUE · 账户总资产曲线' : 'CUMULATIVE RETURN · 区间收益率对比'}
          </span>
          {focusedModelId !== null && onClearFocus && (
            <button type="button" className="clear-focus-btn" onClick={onClearFocus}>
              取消单线聚焦
            </button>
          )}
        </div>

        <div className="seg-control" role="group" aria-label="时间区间切换">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`seg-btn ${range === opt.key ? 'active' : ''}`}
              onClick={() => onRangeChange(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="arena-chart-body">
        {series.length === 0 ? (
          <div style={{ height, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Empty description="暂无净值曲线数据" />
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={height}>
            <LineChart data={series} margin={{ top: 18, right: 36, left: 10, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'JetBrains Mono, monospace' }}
                tickLine={false}
                axisLine={{ stroke: '#cbd5e1' }}
                minTickGap={36}
              />
              <YAxis
                domain={['auto', 'auto']}
                tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'JetBrains Mono, monospace' }}
                tickLine={false}
                axisLine={false}
                width={74}
                tickFormatter={(val: number) =>
                  mode === 'assets'
                    ? `¥${(val / 10000).toFixed(0)}万`
                    : `${val > 0 ? '+' : ''}${val.toFixed(1)}%`
                }
              />
              <Tooltip content={<CustomTooltip mode={mode} />} />
              <ReferenceLine
                y={mode === 'assets' ? 1000000 : 0}
                stroke="#94a3b8"
                strokeDasharray="4 4"
                strokeWidth={1}
              />

              {/* 上证指数 Buy & Hold 基准虚线 */}
              <Line
                type="monotone"
                dataKey={benchKey}
                name="上证指数 Buy&Hold"
                stroke="#94a3b8"
                strokeWidth={1.6}
                strokeDasharray="5 4"
                dot={false}
                activeDot={{ r: 4, fill: '#64748b' }}
                isAnimationActive={false}
              />

              {/* 所有活跃 AI 模型曲线 */}
              {models.map((m) => {
                const isFocused = focusedModelId === null || focusedModelId === m.id;
                const dataKey = mode === 'assets' ? `m_${m.id}_assets` : `m_${m.id}_return`;
                return (
                  <Line
                    key={m.id}
                    type="monotone"
                    dataKey={dataKey}
                    name={m.name}
                    stroke={m.color}
                    strokeWidth={focusedModelId === m.id ? 3 : isFocused ? 2.1 : 1.1}
                    strokeOpacity={isFocused ? 1 : 0.18}
                    dot={false}
                    activeDot={{ r: 5, strokeWidth: 2, stroke: '#ffffff', fill: m.color }}
                    isAnimationActive={false}
                  />
                );
              })}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export default NavChart;
