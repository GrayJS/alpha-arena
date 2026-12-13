import { ArrowUpOutlined, ArrowDownOutlined, ThunderboltOutlined, SyncOutlined } from '@ant-design/icons';
import { Button, Tooltip } from 'antd';
import type { ArenaModelCard, IndexQuote } from '../types/arena';
import { formatCompactCNY, formatSignedPct, getPnLColor } from '../utils/format';

interface MarketIndicesProps {
  indices: Record<string, IndexQuote>;
  highest?: ArenaModelCard | null;
  lowest?: ArenaModelCard | null;
  latestDate?: string | null;
  runningRound?: boolean;
  onRunRound?: () => void;
  onRefresh?: () => void;
}

const ORDERED_KEYS = ['sh', 'sz', 'cyb', 'hs300'];

function MarketIndices({
  indices,
  highest,
  lowest,
  latestDate,
  runningRound,
  onRunRound,
  onRefresh
}: MarketIndicesProps) {
  const list = ORDERED_KEYS.map((k) => indices[k]).filter(Boolean);

  return (
    <div className="ticker-strip terminal-panel">
      <div className="ticker-indices">
        {list.map((idx) => {
          const color = getPnLColor(idx.changePercent);
          const isUp = idx.changePercent >= 0;
          return (
            <div className="ticker-item" key={idx.tsCode || idx.code}>
              <div className="ticker-item-top">
                <span className="ticker-name">{idx.name}</span>
                <span className="ticker-code mono-num">{idx.code}</span>
              </div>
              <div className="ticker-item-bottom mono-num">
                <span className="ticker-price">{idx.price.toFixed(2)}</span>
                <span className="ticker-change" style={{ color }}>
                  {isUp ? <ArrowUpOutlined style={{ fontSize: 10 }} /> : <ArrowDownOutlined style={{ fontSize: 10 }} />}
                  {formatSignedPct(idx.changePercent)}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="ticker-right">
        {highest && (
          <div className="ticker-highlight">
            <span className="ticker-hl-label">领跑</span>
            <span className="ticker-hl-dot" style={{ background: highest.color }} />
            <span className="ticker-hl-name">{highest.name}</span>
            <span className="mono-num ticker-hl-val" style={{ color: getPnLColor(highest.totalReturn) }}>
              {formatCompactCNY(highest.totalAssets)} ({formatSignedPct(highest.totalReturn)})
            </span>
          </div>
        )}

        {lowest && highest && lowest.id !== highest.id && (
          <div className="ticker-highlight ticker-highlight-hide-md">
            <span className="ticker-hl-label">垫底</span>
            <span className="ticker-hl-dot" style={{ background: lowest.color }} />
            <span className="ticker-hl-name">{lowest.name}</span>
            <span className="mono-num ticker-hl-val" style={{ color: getPnLColor(lowest.totalReturn) }}>
              {formatSignedPct(lowest.totalReturn)}
            </span>
          </div>
        )}

        <div className="ticker-actions">
          {onRefresh && (
            <Tooltip title={latestDate ? `最新净值日：${latestDate}，点击刷新` : '刷新实盘数据'}>
              <Button size="small" icon={<SyncOutlined />} onClick={onRefresh} style={{ height: 32 }} />
            </Tooltip>
          )}
          {onRunRound && (
            <Tooltip title="推进一个交易日并触发所有活跃 AI 模型决策、模拟撮合与盯市结算">
              <Button
                type="primary"
                size="small"
                icon={<ThunderboltOutlined />}
                loading={runningRound}
                onClick={onRunRound}
                style={{ height: 32, fontWeight: 600 }}
              >
                触发一轮 AI 交易
              </Button>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  );
}

export default MarketIndices;
